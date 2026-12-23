"""Issue #1731 proof: the newest-sync reads of the two open-lines
tables answer the old window query row for row, in order, and their
plans hold no WindowAgg node.

Both tables are seeded with three items at two sites in three source
systems — two named systems, each with an older and a newer sync, and
the null source system with one sync — every business key carrying
the run's tag, and the seeded rows are deleted again in a
``finally``.  For each table, ``list_latest()`` and the pairs read
equal, row for row and in order, the old window query run directly
here with the module's ``_row_to_dict``; each named system
contributes only its newest sync's rows — 6 each in the full read, 2
each in the pairs read; and the ``EXPLAIN (FORMAT JSON)`` plan of
``_LATEST_SQL + _ORDER_SQL`` has no ``WindowAgg`` node at any depth.
"""

from datetime import UTC, date, datetime
from uuid import uuid4

from app.db.connection import get_connection, get_cursor
from app.db.pairs import pair_in, pair_params
from app.repositories.open_purchase_lines_postgres_repository import (
    _LATEST_SQL as PURCHASE_LATEST_SQL,
)
from app.repositories.open_purchase_lines_postgres_repository import (
    _ORDER_SQL as PURCHASE_ORDER_SQL,
)
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.open_purchase_lines_postgres_repository import (
    _row_to_dict as purchase_row_to_dict,
)
from app.repositories.open_sales_lines_postgres_repository import (
    _LATEST_SQL as SALES_LATEST_SQL,
)
from app.repositories.open_sales_lines_postgres_repository import (
    _ORDER_SQL as SALES_ORDER_SQL,
)
from app.repositories.open_sales_lines_postgres_repository import (
    OpenSalesLinePostgresRepository,
)
from app.repositories.open_sales_lines_postgres_repository import (
    _row_to_dict as sales_row_to_dict,
)

ITEMS = ("I1", "I2", "I3")
SITES = ("S1", "S2")
PAIRS = (("I1", "S2"), ("I3", "S1"))

# The seed's sync moments: the two named systems carry different
# moments, so a read that picked one global newest sync instead of
# the newest sync of each source system would drop rows.
OLD_A = datetime(2026, 1, 1, tzinfo=UTC)
NEW_A = datetime(2026, 2, 1, tzinfo=UTC)
OLD_B = datetime(2026, 3, 1, tzinfo=UTC)
NEW_B = datetime(2026, 4, 1, tzinfo=UTC)
NULL_AS_OF = datetime(2026, 2, 1, tzinfo=UTC)

PURCHASE_COLUMNS = (
    "id, business_key, item_code, site_code, supplier_code, "
    "order_type, open_units, promised_on, ordered_on, as_of, "
    "source_system"
)
SALES_COLUMNS = (
    "id, business_key, item_code, site_code, order_type, "
    "open_units, ship_on, as_of, source_system"
)

# The old window query of each table, written out exactly: the inner
# select takes source_max_as_of from a MAX over a partition of
# source_system.  The proof runs it directly against the seeded rows
# and compares its rows to the repositories' newest-sync reads.
PURCHASE_WINDOW_SQL = (
    "SELECT latest.id, latest.business_key, latest.item_code, "
    "latest.site_code, latest.supplier_code, latest.order_type, "
    "latest.order_nbr, latest.open_units, latest.promised_on, "
    "latest.ordered_on, "
    "latest.as_of, latest.source_system, latest.synced_at "
    "FROM ( "
    "SELECT p.*, MAX(p.as_of) OVER (PARTITION BY p.source_system) "
    "AS source_max_as_of "
    "FROM open_purchase_lines AS p "
    ") AS latest "
    "WHERE latest.as_of = latest.source_max_as_of"
)
SALES_WINDOW_SQL = (
    "SELECT latest.id, latest.business_key, latest.item_code, "
    "latest.site_code, latest.order_type, latest.open_units, "
    "latest.ship_on, latest.as_of, latest.source_system, "
    "latest.synced_at "
    "FROM ( "
    "SELECT p.*, MAX(p.as_of) OVER (PARTITION BY p.source_system) "
    "AS source_max_as_of "
    "FROM open_sales_lines AS p "
    ") AS latest "
    "WHERE latest.as_of = latest.source_max_as_of"
)


def _seed(tag: str, system_a: str, system_b: str):
    """The seed of both tables: their rows, one per sync, item and
    site — every business key tagged for the run — and, of each named
    system, the six business keys of its newest sync."""
    systems = (
        ("a", system_a, ((OLD_A, "old"), (NEW_A, "new"))),
        ("b", system_b, ((OLD_B, "old"), (NEW_B, "new"))),
        ("n", None, ((NULL_AS_OF, "only"),)),
    )
    purchase_rows = []
    sales_rows = []
    newest_keys = {}
    for part, system, syncs in systems:
        for as_of, sync in syncs:
            for item in ITEMS:
                for site in SITES:
                    business_key = f"{tag}-{part}-{sync}-{item}-{site}"
                    purchase_rows.append(
                        (
                            str(uuid4()),
                            business_key,
                            item,
                            site,
                            f"SUP{tag}",
                            "PO",
                            4.0,
                            date(2026, 1, 15),
                            date(2026, 1, 5),
                            as_of,
                            system,
                        )
                    )
                    sales_rows.append(
                        (
                            str(uuid4()),
                            business_key,
                            item,
                            site,
                            "SO",
                            4.0,
                            date(2026, 1, 20),
                            as_of,
                            system,
                        )
                    )
        if system is not None:
            newest_keys[system] = {
                f"{tag}-{part}-new-{item}-{site}" for item in ITEMS for site in SITES
            }
    return purchase_rows, sales_rows, newest_keys


def _insert(table: str, columns: str, rows: list[tuple]) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            placeholders = ", ".join(["%s"] * len(rows[0]))
            cur.executemany(
                f"INSERT INTO {table} ({columns}) VALUES ({placeholders})", rows
            )
        conn.commit()
    finally:
        conn.close()


def _delete(table: str, business_keys: list[str]) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(
                f"DELETE FROM {table} WHERE business_key = ANY(%s)",
                (business_keys,),
            )
        conn.commit()
    finally:
        conn.close()


def _window_rows(window_sql, order_sql, pairs, row_to_dict) -> list[dict]:
    """The old window query run directly: its rows through the
    module's _row_to_dict, the pairs read filtered with the pair
    predicate the module composes into its own SQL."""
    if pairs is None:
        sql = window_sql + order_sql
        params = None
    else:
        sql = (
            window_sql
            + " AND "
            + pair_in("latest.item_code", "latest.site_code")
            + order_sql
        )
        params = pair_params(pairs)
    with get_cursor() as cur:
        cur.execute(sql, params)
        return [row_to_dict(r) for r in cur.fetchall()]


def _node_types(node):
    """Every "Node Type" of a plan node, at any depth of the plan."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "Node Type":
                yield value
            else:
                yield from _node_types(value)
    elif isinstance(node, list):
        for item in node:
            yield from _node_types(item)


def _assert_no_window_agg(latest_sql: str, order_sql: str) -> None:
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute("EXPLAIN (FORMAT JSON) " + latest_sql + order_sql)
            plan = cur.fetchone()[0]
    finally:
        conn.close()
    assert "WindowAgg" not in set(_node_types(plan))


def _assert_table(
    repo,
    window_sql: str,
    latest_sql: str,
    order_sql: str,
    row_to_dict,
    newest_keys: dict,
) -> None:
    # The full read and the pairs read, row for row and in order,
    # equal the old window query run directly.
    full = repo.list_latest()
    assert full == _window_rows(window_sql, order_sql, None, row_to_dict)
    pairs_read = repo.list_latest(pairs=PAIRS)
    assert pairs_read == _window_rows(window_sql, order_sql, PAIRS, row_to_dict)

    # Each named system contributes only its newest sync's rows:
    # its six in the full read, the two of the pairs in the pairs read.
    for system, newest in newest_keys.items():
        full_system = [r for r in full if r["source_system"] == system]
        assert len(full_system) == 6
        assert {r["business_key"] for r in full_system} == newest
        pairs_system = [r for r in pairs_read if r["source_system"] == system]
        assert len(pairs_system) == 2
        assert {r["business_key"] for r in pairs_system} == {
            r["business_key"]
            for r in full_system
            if (r["item_code"], r["site_code"]) in set(PAIRS)
        }

    _assert_no_window_agg(latest_sql, order_sql)


def test_issue1731_freeform() -> None:
    tag = uuid4().hex[:8]
    system_a = f"ERP1731A{tag}"
    system_b = f"ERP1731B{tag}"
    purchase_rows, sales_rows, newest_keys = _seed(tag, system_a, system_b)
    try:
        _insert("open_purchase_lines", PURCHASE_COLUMNS, purchase_rows)
        _insert("open_sales_lines", SALES_COLUMNS, sales_rows)
        _assert_table(
            OpenPurchaseLinePostgresRepository(),
            PURCHASE_WINDOW_SQL,
            PURCHASE_LATEST_SQL,
            PURCHASE_ORDER_SQL,
            purchase_row_to_dict,
            newest_keys,
        )
        _assert_table(
            OpenSalesLinePostgresRepository(),
            SALES_WINDOW_SQL,
            SALES_LATEST_SQL,
            SALES_ORDER_SQL,
            sales_row_to_dict,
            newest_keys,
        )
    finally:
        _delete("open_purchase_lines", [row[1] for row in purchase_rows])
        _delete("open_sales_lines", [row[1] for row in sales_rows])

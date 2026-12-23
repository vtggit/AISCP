"""Issue #1794 proof: the seeders write a proof's rows through the
caller's cursor.

The proof seeds, under its tag, one item-site, three demand events,
three lead-time observations and one on-hand row, plus a second
item-site under a second tag — the seeders commit nothing, so the
proof commits before it looks.  It then checks that every row holds
what it was given, that the database computed the lead times from the
dates alone, that ``delete_seeded`` removes exactly the rows of the
tag it is given, and that the second tag's row stays.  The rows of
both tags are deleted at the end, on every path.
"""

import inspect
from datetime import UTC, date, datetime, timezone

import psycopg2

from app.db.connection import get_connection_params
from tests.factories import (
    delete_seeded,
    insert_demand_events,
    insert_item_site,
    insert_lead_times,
    insert_on_hand,
)

TAG = "1794"
TAG_B = "1794b"

# Codes no other proof uses: an item-site, like an on-hand row, is
# unique by its item and site.
ITEM = "ITEM-1794-A"
ITEM_B = "ITEM-1794-B"
SITE = "SITE-1794"
SUPPLIER = "SUP-1794"

# The days' quantities, given out of date order.
DAILY = {
    date(2026, 11, 6): 4,
    date(2026, 11, 2): 2,
    date(2026, 11, 4): 3,
}
# Spans of 8, 10 and 12 days, in the order the rows are numbered.
SPANS = [
    (date(2026, 11, 2), date(2026, 11, 10)),
    (date(2026, 11, 5), date(2026, 11, 15)),
    (date(2026, 11, 8), date(2026, 11, 20)),
]
AS_OF = datetime(2026, 12, 4, 7, 30, tzinfo=UTC)

TABLES = (
    ("item_sites", "id-is-"),
    ("demand_events", "id-de-"),
    ("lead_time_observations", "id-lt-"),
    ("on_hand", "id-oh-"),
)


def _rows(sql: str, params: tuple = ()) -> list[dict]:
    """Run one read query on a fresh connection and return the rows as
    dicts — a fresh connection sees only what has been committed."""
    conn = psycopg2.connect(**get_connection_params())
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            columns = [column[0] for column in cur.description]
            return [dict(zip(columns, row)) for row in cur.fetchall()]
    finally:
        conn.close()


def _seeded_count(tag: str) -> int:
    """How many rows the seeders stamped with ``tag`` the database holds."""
    total = 0
    for table, prefix in TABLES:
        (row,) = _rows(
            "SELECT count(*) FROM " + table + " WHERE id LIKE %s",
            (f"{prefix}{tag}-%",),
        )
        total += row["count"]
    return total


def test_issue1794_freeform() -> None:
    # Each seeder writes through the caller's cursor, its first
    # argument, and takes the tag keyword-only, with no default.
    for seeder in (
        insert_item_site,
        insert_demand_events,
        insert_lead_times,
        insert_on_hand,
        delete_seeded,
    ):
        parameters = inspect.signature(seeder).parameters
        first = next(iter(parameters.values()))
        assert first.name == "cur"
        assert first.kind is inspect.Parameter.POSITIONAL_OR_KEYWORD
        assert parameters["tag"].kind is inspect.Parameter.KEYWORD_ONLY
        assert parameters["tag"].default is inspect.Parameter.empty

    conn = psycopg2.connect(**get_connection_params())
    try:
        with conn.cursor() as cur:
            item_site_id = insert_item_site(
                cur,
                ITEM,
                SITE,
                tag=TAG,
                unit_cost=12.5,
                reorder_point=40,
                safety_stock=15,
            )
            demand_count = insert_demand_events(cur, ITEM, SITE, DAILY, tag=TAG)
            lead_count = insert_lead_times(
                cur, ITEM, SPANS, tag=TAG, supplier_code=SUPPLIER
            )
            on_hand_id = insert_on_hand(cur, ITEM, SITE, 250, AS_OF, tag=TAG)
            # The second tag seeds an item-site of its own, since an
            # item-site is unique by its item and site.
            item_site_b_id = insert_item_site(cur, ITEM_B, SITE, tag=TAG_B)

        assert item_site_id == f"id-is-{TAG}-{ITEM}-{SITE}"
        assert on_hand_id == f"id-oh-{TAG}-{ITEM}-{SITE}"
        assert demand_count == 3
        assert lead_count == 3

        # The seeders commit nothing: on a fresh connection none of
        # the rows is visible until the caller commits.
        assert _seeded_count(TAG) == 0
        assert _seeded_count(TAG_B) == 0

        conn.commit()
        assert _seeded_count(TAG) == 8

        # The item-site holds what it was given, and nothing it was
        # not given.
        (item_site,) = _rows("SELECT * FROM item_sites WHERE id = %s", (item_site_id,))
        assert item_site["item_code"] == ITEM
        assert item_site["site_code"] == SITE
        assert item_site["unit_cost"] == 12.5
        assert item_site["reorder_point"] == 40
        assert item_site["safety_stock"] == 15
        assert item_site["max_qty"] is None
        assert item_site["order_qty"] is None
        assert item_site["master_lead_time_days"] is None
        assert item_site["source_system"] == "test"

        # The demand events: one per day, stored in date order, with
        # the quantities, the event type and the keys given.
        events = _rows(
            "SELECT * FROM demand_events WHERE item_code = %s AND site_code = %s "
            "ORDER BY ctid",
            (ITEM, SITE),
        )
        expected_events = [
            (
                f"id-de-{TAG}-{ITEM}-{SITE}-{day.isoformat()}",
                f"de-{TAG}-{ITEM}-{SITE}-{day.isoformat()}",
                day,
                DAILY[day],
            )
            for day in sorted(DAILY)
        ]
        assert [
            (
                event["id"],
                event["business_key"],
                event["occurred_on"],
                event["quantity"],
            )
            for event in events
        ] == expected_events
        assert all(event["event_type"] == "shipment" for event in events)
        assert all(event["source_system"] == "test" for event in events)

        # The lead-time observations: the database computed the days
        # from the dates alone, and the rows carry the keys, the
        # supplier and no site given.
        observations = _rows(
            "SELECT * FROM lead_time_observations WHERE item_code = %s ORDER BY ctid",
            (ITEM,),
        )
        assert [
            (observation["ordered_on"], observation["received_on"])
            for observation in observations
        ] == SPANS
        assert [observation["lead_time_days"] for observation in observations] == [
            8,
            10,
            12,
        ]
        for n, (observation, (ordered_on, received_on)) in enumerate(
            zip(observations, SPANS)
        ):
            assert observation["lead_time_days"] == (received_on - ordered_on).days
            assert observation["supplier_code"] == SUPPLIER
            assert observation["site_code"] is None
            assert observation["source_system"] == "test"
            assert observation["id"] == f"id-lt-{TAG}-{ITEM}-{SUPPLIER}-any-{n}"
            assert observation["business_key"] == f"lt-{TAG}-{ITEM}-{SUPPLIER}-any-{n}"

        # The on-hand row holds the quantity and the as-of given.
        (on_hand,) = _rows("SELECT * FROM on_hand WHERE id = %s", (on_hand_id,))
        assert on_hand["quantity_on_hand"] == 250
        assert on_hand["as_of"] == AS_OF
        assert on_hand["source_system"] == "test"

        # delete_seeded removes exactly the rows of the tag it is
        # given, and leaves the other tag's row in place.
        with conn.cursor() as cur:
            deleted = delete_seeded(cur, tag=TAG)
        assert deleted == 8
        conn.commit()
        assert _seeded_count(TAG) == 0
        (remaining,) = _rows(
            "SELECT * FROM item_sites WHERE id = %s", (item_site_b_id,)
        )
        assert remaining["item_code"] == ITEM_B
    finally:
        # The rows of both tags go, even when an assertion failed
        # above and left the writer's transaction open.
        conn.rollback()
        with conn.cursor() as cur:
            delete_seeded(cur, tag=TAG)
            delete_seeded(cur, tag=TAG_B)
        conn.commit()
        conn.close()

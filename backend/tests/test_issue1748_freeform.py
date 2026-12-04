"""Issue #1748 proof: the decision reads live in one shared class.

Each of the three decision repositories subclasses ``DecisionReads``,
names its decision table in ``table``, and keeps none of ``history``,
``current`` or ``current_all`` in its own class body.  Through its own
``insert``, each repository stores four decisions at one site under
item codes only this proof uses — item A, then item B, then item A
twice more: ``history`` of item A with limit 10 returns A's three
ids, newest first, and with limit 1 and offset 1 only the middle one;
``current_all()`` and ``current(1000, 0)`` each return the last A and
then the B, among the rows with the proof's item codes.  The proof
deletes its rows at the end, even when an assertion fails.
"""

import uuid
from datetime import date

import psycopg2.sql

from app.db.connection import get_connection
from app.repositories.decision_reads import DecisionReads
from app.repositories.excess_decisions_postgres_repository import (
    ExcessDecisionPostgresRepository,
)
from app.repositories.planner_decisions_postgres_repository import (
    PlannerDecisionPostgresRepository,
)
from app.repositories.stockout_decisions_postgres_repository import (
    StockoutDecisionPostgresRepository,
)

AS_OF = date(2026, 12, 4)
DECIDED_BY = "issue1748-proof"

# One run, one site, and item codes only this proof uses: no other
# row of any decision table can share them.
RUN = uuid.uuid4().hex[:12]
SITE = f"SITE-1748-{RUN}"
ITEM_A = f"I1748A-{RUN}"
ITEM_B = f"I1748B-{RUN}"


def _decision_ids() -> list[str]:
    # Four ids that sort lexicographically in the order they are
    # inserted, so id DESC orders them as the reads promise.
    return [f"i1748-{RUN}-{index:02d}" for index in range(4)]


def _check(repo, table: str, insert_one) -> None:
    # The shared class: a subclass of DecisionReads, its table named,
    # and none of the three reads in its own class body.
    assert issubclass(type(repo), DecisionReads)
    assert type(repo).table == table
    for name in ("history", "current", "current_all"):
        assert name not in type(repo).__dict__

    # The reads: four decisions at one site — item A, then item B,
    # then item A twice more — stored through the repository's own
    # insert.  Its rows are deleted at the end, even when an
    # assertion fails.
    first_a_id, only_b_id, middle_a_id, last_a_id = _decision_ids()
    try:
        for item_code, decision_id in (
            (ITEM_A, first_a_id),
            (ITEM_B, only_b_id),
            (ITEM_A, middle_a_id),
            (ITEM_A, last_a_id),
        ):
            insert_one(item_code, decision_id)

        history = repo.history(ITEM_A, SITE, 10, 0)
        assert [row["id"] for row in history] == [
            last_a_id,
            middle_a_id,
            first_a_id,
        ]

        paged = repo.history(ITEM_A, SITE, 1, 1)
        assert [row["id"] for row in paged] == [middle_a_id]

        for current in (repo.current_all(), repo.current(1000, 0)):
            assert [
                row["id"] for row in current if row["item_code"] in (ITEM_A, ITEM_B)
            ] == [last_a_id, only_b_id]
    finally:
        conn = get_connection()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    psycopg2.sql.SQL(
                        "DELETE FROM {table} WHERE item_code = ANY(%s)"
                    ).format(table=psycopg2.sql.Identifier(table)),
                    ([ITEM_A, ITEM_B],),
                )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def test_issue1748_freeform():
    planner = PlannerDecisionPostgresRepository()
    excess = ExcessDecisionPostgresRepository()
    stockout = StockoutDecisionPostgresRepository()

    def planner_insert(item_code: str, decision_id: str) -> dict:
        return planner.insert(
            id=decision_id,
            item_code=item_code,
            site_code=SITE,
            decision="accepted",
            reason=None,
            snooze_until=None,
            as_of=AS_OF,
            recommended_reorder_point_units=12,
            current_reorder_point=None,
            money_at_stake=None,
            decided_by=DECIDED_BY,
            decided_by_name=None,
        )

    def excess_insert(item_code: str, decision_id: str) -> dict:
        return excess.insert(
            id=decision_id,
            item_code=item_code,
            site_code=SITE,
            decision="accepted",
            action=None,
            reason=None,
            snooze_until=None,
            as_of=AS_OF,
            category="excess",
            dead_reason=None,
            on_hand_units=100.0,
            excess_units=40.0,
            money_tied_up=None,
            decided_by=DECIDED_BY,
            decided_by_name=None,
        )

    def stockout_insert(item_code: str, decision_id: str) -> dict:
        return stockout.insert(
            id=decision_id,
            item_code=item_code,
            site_code=SITE,
            decision="accepted",
            action=None,
            reason=None,
            snooze_until=None,
            as_of=AS_OF,
            category="likely",
            p_stockout=0.8,
            on_hand_units=5.0,
            open_supply_units=0.0,
            expected_units_short=30.0,
            money_at_risk=None,
            decided_by=DECIDED_BY,
            decided_by_name=None,
        )

    _check(planner, "planner_decisions", planner_insert)
    _check(excess, "excess_decisions", excess_insert)
    _check(stockout, "stockout_decisions", stockout_insert)

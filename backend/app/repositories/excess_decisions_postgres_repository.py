"""PostgreSQL repository for excess_decisions (append-only).

Every excess decision is stored as a new row that snapshots the
item-site's current dead-and-excess ranked row at decision time.  Rows
are never updated or deleted: the history of an item-site is the full
sequence of its decisions, and its current decision is the latest one
(by decided_at, id breaking ties).
"""

from datetime import date

import psycopg2.extras

from app.db.connection import get_connection
from app.repositories.decision_reads import DecisionReads


class ExcessDecisionPostgresRepository(DecisionReads):
    """PostgreSQL repository for the excess_decisions table."""

    table = "excess_decisions"

    def insert(
        self,
        *,
        id: str,
        item_code: str,
        site_code: str,
        decision: str,
        action: str | None,
        reason: str | None,
        snooze_until: date | None,
        as_of: date,
        category: str,
        dead_reason: str | None,
        on_hand_units: float,
        excess_units: float,
        money_tied_up: float | None,
        decided_by: str,
        decided_by_name: str | None,
    ) -> dict:
        """Store one new decision and return the stored row.

        decided_by stores the token subject and decided_by_name the
        caller's display name (null when the caller has none).
        decided_at is left to the column's server default (now()), so
        the stored row carries the database's decision time.  Because
        this is the only write path and it is an INSERT, earlier
        decisions can never be changed or deleted.
        """
        conn = get_connection()
        try:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                cur.execute(
                    "INSERT INTO excess_decisions "
                    "(id, item_code, site_code, decision, action, reason, "
                    "snooze_until, as_of, category, dead_reason, on_hand_units, "
                    "excess_units, money_tied_up, decided_by, decided_by_name) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
                    "RETURNING *",
                    (
                        id,
                        item_code,
                        site_code,
                        decision,
                        action,
                        reason,
                        snooze_until,
                        as_of,
                        category,
                        dead_reason,
                        on_hand_units,
                        excess_units,
                        money_tied_up,
                        decided_by,
                        decided_by_name,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
            return dict(row)
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

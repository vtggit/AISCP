"""Shared reads for the decision tables.

The planner, excess and stockout decisions each live in their own
append-only table, and the rows of the three tables share one shape:
a decision of one item-site, its current decision being the latest
row per (item_code, site_code) by decided_at, id breaking ties.
``DecisionReads`` holds the reads the three tables have in common; a
subclass names its decision table in ``table`` and inherits
``history``, ``current`` and ``current_all``.  The table name goes
into the SQL as a quoted identifier through ``psycopg2.sql``; every
value stays a query parameter.
"""

import psycopg2.sql

from app.db.connection import get_cursor


class DecisionReads:
    """The shared reads of a decision table.

    ``table`` is the decision table this subclass reads.  Every read
    selects from it, with the table name quoted as an identifier and
    every other value bound as a query parameter.
    """

    table: str

    def history(
        self, item_code: str, site_code: str, limit: int, offset: int
    ) -> list[dict]:
        """Every decision of one item-site, newest first.

        Ordered by decided_at DESC with id DESC as the tiebreaker, so
        rows decided in the same instant still come back in a stable
        order (the later-inserted id sorts first).
        """
        query = psycopg2.sql.SQL(
            "SELECT * FROM {table} "
            "WHERE item_code = %s AND site_code = %s "
            "ORDER BY decided_at DESC, id DESC "
            "LIMIT %s OFFSET %s"
        ).format(table=psycopg2.sql.Identifier(self.table))
        with get_cursor() as cur:
            cur.execute(query, (item_code, site_code, limit, offset))
            return [dict(row) for row in cur.fetchall()]

    def current(self, limit: int, offset: int) -> list[dict]:
        """The current decision of every item-site that has one.

        The current decision is the latest row per (item_code,
        site_code) by decided_at, id breaking ties; the result is
        ordered by decided_at DESC with id DESC as the tiebreaker.
        """
        query = psycopg2.sql.SQL(
            "SELECT d.* FROM {table} AS d "
            "JOIN (SELECT DISTINCT ON (item_code, site_code) id "
            "      FROM {table} "
            "      ORDER BY item_code, site_code, decided_at DESC, id DESC) "
            "      AS latest ON latest.id = d.id "
            "ORDER BY d.decided_at DESC, d.id DESC "
            "LIMIT %s OFFSET %s"
        ).format(table=psycopg2.sql.Identifier(self.table))
        with get_cursor() as cur:
            cur.execute(query, (limit, offset))
            return [dict(row) for row in cur.fetchall()]

    def current_all(self) -> list[dict]:
        """The current decision of every item-site that has one, unbounded.

        The same latest-row-per-(item_code, site_code) selection as
        ``current`` (latest by decided_at, id breaking ties), but without
        LIMIT/OFFSET: callers that must see every current decision in a
        single query (the decision enrichment of the ranked rows) must
        not be limited to one page of results, or an item-site whose
        current decision sits past the first page would be reported as
        undecided.
        """
        query = psycopg2.sql.SQL(
            "SELECT d.* FROM {table} AS d "
            "JOIN (SELECT DISTINCT ON (item_code, site_code) id "
            "      FROM {table} "
            "      ORDER BY item_code, site_code, decided_at DESC, id DESC) "
            "      AS latest ON latest.id = d.id "
            "ORDER BY d.decided_at DESC, d.id DESC"
        ).format(table=psycopg2.sql.Identifier(self.table))
        with get_cursor() as cur:
            cur.execute(query)
            return [dict(row) for row in cur.fetchall()]

"""Issue #1703 proof: the plain-dict rows of ``get_cursor()``.

``app.db.connection.get_cursor()`` opens its cursors — inside a
``one_connection()`` block as outside one — with
``app.db.connection._DictRowCursor`` instead of
``psycopg2.extras.RealDictCursor``: its ``fetchone``, ``fetchmany``,
``fetchall`` and iteration each answer a row as a plain ``dict``
keyed by the column names of the cursor's ``description``, in
column order — a repeated column name keeps the last column's
value, as ``RealDictRow`` does — and ``fetchone`` answers ``None``
past the last row, as before.

Proved here, on the test database migrated to head, reading through
``get_cursor()`` once inside a ``one_connection()`` block and once
outside one:

* ``SELECT 1 AS a, 'x' AS b, NULL::text AS c`` — ``fetchone()`` is
  exactly ``{"a": 1, "b": "x", "c": None}``, of type exactly
  ``dict``, and a further ``fetchone()`` is ``None``;
* ``SELECT g AS n FROM generate_series(1, 3) AS g`` — ``fetchall()``
  is ``[{"n": 1}, {"n": 2}, {"n": 3}]``, each of type ``dict``; run
  again, ``fetchmany(2)`` answers the first two rows, and iterating
  the cursor after a third run answers all three;
* ``SELECT 1 AS a, 2 AS a`` — ``fetchone()`` is ``{"a": 2}``, the
  later column winning;
* with ``psycopg2.extras.RealDictRow.__init__`` wrapped through
  ``monkeypatch`` to count its calls, one ``get_cursor()`` read of
  ``SELECT g FROM generate_series(1, 1000) AS g`` creates no
  ``RealDictRow``: the count stays 0.
"""

import psycopg2
import psycopg2.extras

from app.db.connection import get_cursor, one_connection


def test_issue1703_freeform(client, monkeypatch):
    # -- One row inside a one_connection() block -------------------------
    with one_connection(), get_cursor() as cur:
        cur.execute("SELECT 1 AS a, 'x' AS b, NULL::text AS c")
        row = cur.fetchone()
        assert row == {"a": 1, "b": "x", "c": None}
        assert type(row) is dict
        assert cur.fetchone() is None

    # -- Three rows outside any block --------------------------------------
    with get_cursor() as cur:
        cur.execute("SELECT g AS n FROM generate_series(1, 3) AS g")
        rows = cur.fetchall()
    assert rows == [{"n": 1}, {"n": 2}, {"n": 3}]
    assert all(type(row) is dict for row in rows)

    with get_cursor() as cur:
        cur.execute("SELECT g AS n FROM generate_series(1, 3) AS g")
        assert cur.fetchmany(2) == [{"n": 1}, {"n": 2}]

    with get_cursor() as cur:
        cur.execute("SELECT g AS n FROM generate_series(1, 3) AS g")
        assert list(cur) == [{"n": 1}, {"n": 2}, {"n": 3}]

    # -- A repeated column name keeps the later column ----------------------
    with get_cursor() as cur:
        cur.execute("SELECT 1 AS a, 2 AS a")
        row = cur.fetchone()
        assert row == {"a": 2}
        assert type(row) is dict

    # -- No RealDictRow is created for the rows the cursor answers ----------
    created = 0
    realdict_init = psycopg2.extras.RealDictRow.__init__

    def counting_init(self, *args, **kwargs):
        nonlocal created
        created += 1
        realdict_init(self, *args, **kwargs)

    monkeypatch.setattr(psycopg2.extras.RealDictRow, "__init__", counting_init)
    with get_cursor() as cur:
        cur.execute("SELECT g FROM generate_series(1, 1000) AS g")
        rows = cur.fetchall()
    assert len(rows) == 1000
    assert created == 0

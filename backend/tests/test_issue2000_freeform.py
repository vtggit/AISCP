"""Issue #2000 proof: the five pure CSV writers guard tab- and
carriage-return-prefixed cells.

``drift_csv``, ``excess_csv``, ``stockout_csv``, ``changes_csv`` and
``planning_parameters_csv`` in ``app.recommend.export`` are each called
with the one row ``{"item_code": value}``.  Every answer starts with
the UTF-8 byte-order mark; with the mark dropped, ``csv.reader`` over
``io.StringIO(text, newline="")`` leaves the header row and the one
data row.  The ``item_code`` cell of that row is the value with a
single quote before it when its first character is a tab, a carriage
return, ``=``, ``+``, ``-`` or ``@``, and the value itself when the
first character is anything else — a space, a digit, a quote, or a
formula-like character only further in the cell.
"""

import csv
import io
from collections.abc import Callable

from app.recommend.export import (
    changes_csv,
    drift_csv,
    excess_csv,
    planning_parameters_csv,
    stockout_csv,
)

#: The five writers, by the name each failure reports.
WRITERS: tuple[tuple[str, Callable[[dict], str]], ...] = (
    ("drift_csv", drift_csv),
    ("excess_csv", excess_csv),
    ("stockout_csv", stockout_csv),
    ("changes_csv", changes_csv),
    ("planning_parameters_csv", planning_parameters_csv),
)

#: First characters that make a spreadsheet read the cell as a
#: formula: a tab, a carriage return, '=', '+', '-' and '@'.
GUARDED = ("\t=1+1", "\r=1+1", "\t", "\r", "=1+1", "+1", "-1", "@SUM(A1)")

#: The first character is not a formula prefix: the cell is unchanged.
PLAIN = ("A-1", " =1", "x\t=1", "1\r", "'=1")


def _item_code_cell(name: str, writer: Callable[[dict], str], value: str) -> str:
    """The ``item_code`` cell of the one data row of ``writer``'s CSV."""
    text = writer([{"item_code": value}])
    assert text.startswith("\ufeff"), f"{name} {value!r} does not start with the BOM"
    rows = list(csv.reader(io.StringIO(text[1:], newline="")))
    assert len(rows) == 2, f"{name} {value!r} expected one header and one data row"
    return rows[1][rows[0].index("item_code")]


def test_issue2000_freeform() -> None:
    for name, writer in WRITERS:
        for value in GUARDED:
            cell = _item_code_cell(name, writer, value)
            expected = "'" + value
            assert cell == expected, f"{name} {value!r} expected {expected!r}"
        for value in PLAIN:
            cell = _item_code_cell(name, writer, value)
            assert cell == value, f"{name} {value!r} expected the value unchanged"

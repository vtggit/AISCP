"""Issue #1652 proof: the item-warehouse reader and the line-field
check answer an int beyond the float range with their explicit errors
instead of leaking the overflow.
"""

import pytest

from app.feed.acumatica_client import (
    AcumaticaClient,
    AcumaticaError,
    _finite_number,
)


def test_issue1652_freeform() -> None:
    # The item-warehouse reader: an int too large to convert to a
    # float is the malformed-field error naming the field it sits in.
    with pytest.raises(AcumaticaError) as excinfo:
        AcumaticaClient._item_warehouse_state(
            {"ReorderPoint": {"value": 10**400}, "MaxQty": {"value": 5}},
            "the read",
        )
    assert str(excinfo.value) == "the read returned a malformed field ReorderPoint"

    # A number comes back as a float and a null is 0.0, with the
    # missing override flags False.
    state = AcumaticaClient._item_warehouse_state(
        {"ReorderPoint": {"value": 3}, "MaxQty": {"value": None}},
        "the read",
    )
    assert state == {
        "reorder_point": 3.0,
        "max_qty": 0.0,
        "override_reorder_point": False,
        "override_max_qty": False,
    }
    assert type(state["reorder_point"]) is float

    # The line-field check: an int too large to convert to a float
    # gets the non-finite message, and a large-but-fitting int is
    # returned unchanged, still an int.
    with pytest.raises(ValueError) as excinfo:
        _finite_number(10**400, "orders[0].lines[0].quantity", positive=True)
    assert str(excinfo.value) == "orders[0].lines[0].quantity must be a finite number"
    fitting = _finite_number(10**15, "q", positive=True)
    assert fitting == 10**15
    assert type(fitting) is int

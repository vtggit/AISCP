"""Issue #1803 proof: the OData row layer lives in app.odata.rows.

The row models and row flattening the /odata collection endpoints
serve with moved out of ``backend/app/api/odata.py`` into
``app.odata.rows``: the five row models the feed's sets expose
(``ForecastRow``, ``ChangesRow``, ``DecisionRow``,
``ExcessDecisionRow`` and ``StockoutDecisionRow``) under their own
names, the four flatteners public without their leading underscore
(``flatten_changes_row``, ``flatten_decision_row``,
``flatten_excess_decision_row`` and
``flatten_stockout_decision_row``) and the three status rules only
the moved flatteners use (``_decision_status``,
``_excess_decision_status`` and ``_stockout_decision_status``).  The
proof shows the moved code lives in the new module and behaves as
before, and that the router serves through it — the feed's credential
set and the change rows, the three decision repositories and the
excess and stockout ranked functions stubbed, no database.
"""

import base64
from datetime import date, datetime
from decimal import Decimal

from fastapi.testclient import TestClient

import app.api.odata as odata_api
from app.main import app
from app.odata.rows import (
    ChangesRow,
    DecisionRow,
    ExcessDecisionRow,
    ForecastRow,
    StockoutDecisionRow,
    _decision_status,
    _excess_decision_status,
    _stockout_decision_status,
    flatten_changes_row,
    flatten_decision_row,
    flatten_excess_decision_row,
    flatten_stockout_decision_row,
)

ODATA_USER = "odata-machine-1803"
ODATA_PASSWORD = "feed-secret-1803"


def _basic(user: str, password: str) -> str:
    """An HTTP Basic Authorization header value for user/password."""
    token = base64.b64encode(f"{user}:{password}".encode()).decode("ascii")
    return f"Basic {token}"


def _change_row(**overrides):
    """One raw change row, shaped as recommendation_changes returns it."""
    row = {
        "item_code": "ITEM-1803-A",
        "site_code": "SITE-1803",
        "status_then": "ok",
        "status_now": "ok",
        "reorder_point_units_then": 30,
        "reorder_point_units_now": 40,
        "change_units": 10,
        "primary_driver": "demand_level",
        "unit_cost": Decimal("2.50"),
        "money": Decimal("25.00"),
        "since": date(2026, 11, 1),
        "as_of": date(2026, 12, 1),
        "contributions": {
            "demand_level": 6.0,
            "demand_variability": 2.0,
            "lead_time": 1.5,
            "lead_time_variability": 0.5,
        },
        "inputs_then": {"d": 8.0, "lt": 7},
        "inputs_now": {"d": 10.0, "lt": 5},
        "notes": ["demand up", "lead time down"],
    }
    row.update(overrides)
    return row


def _planner_decision_row(**overrides):
    """One current planner decision row, shaped as the repository
    returns it (the stored decided_by included, the feed drops it)."""
    row = {
        "item_code": "ITEM-1803-B",
        "site_code": "SITE-1803",
        "decision": "accepted",
        "reason": "demand shifted",
        "snooze_until": None,
        "as_of": date(2026, 12, 1),
        "recommended_reorder_point_units": 40,
        "current_reorder_point": 38.0,
        "money_at_stake": 100.0,
        "erp_reorder_point": 40.5,
        "decided_at": datetime(2026, 12, 2, 9, 0),
        "decided_by": "planner-1803",
    }
    row.update(overrides)
    return row


def _excess_decision_row(**overrides):
    """One current excess decision row, shaped as the repository
    returns it."""
    row = {
        "item_code": "ITEM-1803-C",
        "site_code": "SITE-1803",
        "decision": "accepted",
        "action": "use",
        "reason": None,
        "snooze_until": None,
        "as_of": date(2026, 12, 1),
        "category": "dead",
        "excess_units": 12.0,
        "money_tied_up": 30.0,
        "decided_at": datetime(2026, 12, 2, 10, 0),
        "decided_by": "planner-1803",
    }
    row.update(overrides)
    return row


def _stockout_decision_row(**overrides):
    """One current stockout decision row, shaped as the repository
    returns it."""
    row = {
        "item_code": "ITEM-1803-D",
        "site_code": "SITE-1803",
        "decision": "accepted",
        "action": None,
        "reason": "on hand low",
        "snooze_until": None,
        "as_of": date(2026, 12, 1),
        "category": "likely",
        "p_stockout": 0.4,
        "money_at_risk": 50.0,
        "decided_at": datetime(2026, 12, 2, 11, 0),
        "decided_by": "planner-1803",
    }
    row.update(overrides)
    return row


def test_issue1803_freeform(monkeypatch):
    # The moved code lives in app.odata.rows: the five row models, the
    # four public flatteners and the three status rules.
    for moved in (
        ForecastRow,
        ChangesRow,
        DecisionRow,
        ExcessDecisionRow,
        StockoutDecisionRow,
        flatten_changes_row,
        flatten_decision_row,
        flatten_excess_decision_row,
        flatten_stockout_decision_row,
        _decision_status,
        _excess_decision_status,
        _stockout_decision_status,
    ):
        assert moved.__module__ == "app.odata.rows"

    # The router's names for the row models and the flatteners are the
    # moved objects, and the feed no longer imports date and datetime
    # itself.
    assert odata_api.ForecastRow is ForecastRow
    assert odata_api.ChangesRow is ChangesRow
    assert odata_api.DecisionRow is DecisionRow
    assert odata_api.ExcessDecisionRow is ExcessDecisionRow
    assert odata_api.StockoutDecisionRow is StockoutDecisionRow
    assert odata_api._flatten_changes_row is flatten_changes_row
    assert odata_api._flatten_decision_row is flatten_decision_row
    assert odata_api._flatten_excess_decision_row is flatten_excess_decision_row
    assert odata_api._flatten_stockout_decision_row is flatten_stockout_decision_row
    assert not hasattr(odata_api, "date")
    assert not hasattr(odata_api, "datetime")

    # _SETS pairs the five sets with the moved models.
    for set_name, model in (
        ("Forecast", ForecastRow),
        ("Changes", ChangesRow),
        ("Decisions", DecisionRow),
        ("ExcessDecisions", ExcessDecisionRow),
        ("StockoutDecisions", StockoutDecisionRow),
    ):
        assert (set_name, model) in odata_api._SETS

    # flatten_changes_row carries the rank it is given, converts
    # unit_cost and money to floats, flattens the contributions and
    # the inputs then and now, and joins the notes with "; ".
    flat = flatten_changes_row(_change_row(), 7)
    assert flat["rank"] == 7
    assert isinstance(flat["unit_cost"], float) and flat["unit_cost"] == 2.5
    assert isinstance(flat["money"], float) and flat["money"] == 25.0
    assert flat["demand_level"] == 6.0
    assert flat["demand_variability"] == 2.0
    assert flat["lead_time"] == 1.5
    assert flat["lead_time_variability"] == 0.5
    assert flat["d_then"] == 8.0
    assert flat["d_now"] == 10.0
    assert flat["lt_then"] == 7
    assert flat["lt_now"] == 5
    assert flat["notes"] == "demand up; lead time down"

    # For a row without them, those values are null and the notes are
    # the empty string.
    sparse_raw = _change_row(
        unit_cost=None,
        money=None,
        contributions=None,
        inputs_then=None,
        inputs_now=None,
    )
    sparse_raw.pop("notes")
    sparse = flatten_changes_row(sparse_raw, 2)
    assert sparse["rank"] == 2
    assert sparse["unit_cost"] is None
    assert sparse["money"] is None
    for name in (
        "demand_level",
        "demand_variability",
        "lead_time",
        "lead_time_variability",
        "d_then",
        "d_now",
        "lt_then",
        "lt_now",
    ):
        assert sparse[name] is None
    assert sparse["notes"] == ""

    # flatten_decision_row: applied within 1 of the recommendation
    # (40.5 against 40), outstanding at 41.5 or with no ERP reorder
    # point, the dismissal itself otherwise; it carries the stored
    # current_reorder_point as reorder_point_at_decision and drops
    # decided_by.
    accepted = flatten_decision_row(_planner_decision_row())
    assert accepted["status"] == "applied"
    assert accepted["reorder_point_at_decision"] == 38.0
    assert "decided_by" not in accepted
    assert (
        flatten_decision_row(_planner_decision_row(erp_reorder_point=41.5))["status"]
        == "outstanding"
    )
    assert (
        flatten_decision_row(_planner_decision_row(erp_reorder_point=None))["status"]
        == "outstanding"
    )
    assert (
        flatten_decision_row(_planner_decision_row(decision="dismissed"))["status"]
        == "dismissed"
    )

    # flatten_excess_decision_row: an accepted decision is outstanding
    # while its item-site is in the ranked rows, with the ranked
    # row's excess_units now; once it is not, applied with null.
    ranked_by_key = {
        ("ITEM-1803-C", "SITE-1803"): {
            "item_code": "ITEM-1803-C",
            "site_code": "SITE-1803",
            "excess_units": 8.0,
        }
    }
    excess_listed = flatten_excess_decision_row(_excess_decision_row(), ranked_by_key)
    assert excess_listed["status"] == "outstanding"
    assert excess_listed["excess_units_at_decision"] == 12.0
    assert excess_listed["excess_units_now"] == 8.0
    assert "decided_by" not in excess_listed
    excess_gone = flatten_excess_decision_row(_excess_decision_row(), {})
    assert excess_gone["status"] == "applied"
    assert excess_gone["excess_units_now"] is None

    # flatten_stockout_decision_row does the same with p_stockout.
    stockout_ranked_by_key = {
        ("ITEM-1803-D", "SITE-1803"): {
            "item_code": "ITEM-1803-D",
            "site_code": "SITE-1803",
            "p_stockout": 0.3,
        }
    }
    stockout_listed = flatten_stockout_decision_row(
        _stockout_decision_row(), stockout_ranked_by_key
    )
    assert stockout_listed["status"] == "outstanding"
    assert stockout_listed["p_stockout_at_decision"] == 0.4
    assert stockout_listed["p_stockout_now"] == 0.3
    assert "decided_by" not in stockout_listed
    stockout_gone = flatten_stockout_decision_row(_stockout_decision_row(), {})
    assert stockout_gone["status"] == "applied"
    assert stockout_gone["p_stockout_now"] is None

    # The status rules: a snooze keeps its own kind, a dismissal its
    # own, and an accepted decision still listed is outstanding.
    assert _decision_status("snoozed", 40, 40.0) == "snoozed"
    assert _excess_decision_status("dismissed", True) == "dismissed"
    assert _stockout_decision_status("accepted", True) == "outstanding"

    # The router serves through the moved code: the feed's credential
    # set and the change rows, the three decision repositories and the
    # excess and stockout ranked functions replaced by stubs.
    monkeypatch.setenv("AIERP_ODATA_USER", ODATA_USER)
    monkeypatch.setenv("AIERP_ODATA_PASSWORD", ODATA_PASSWORD)
    second_change = _change_row(
        item_code="ITEM-1803-B2",
        unit_cost=None,
        money=None,
        contributions=None,
        inputs_then=None,
        inputs_now=None,
    )
    second_change.pop("notes")
    monkeypatch.setattr(
        odata_api,
        "recommendation_changes",
        lambda: [_change_row(), second_change],
    )
    monkeypatch.setattr(
        odata_api._repo, "current_decisions", lambda: [_planner_decision_row()]
    )
    monkeypatch.setattr(
        odata_api._excess_repo, "current_all", lambda: [_excess_decision_row()]
    )
    monkeypatch.setattr(
        odata_api._stockout_repo, "current_all", lambda: [_stockout_decision_row()]
    )
    monkeypatch.setattr(
        odata_api,
        "excess_ranked",
        lambda: [
            {
                "item_code": "ITEM-1803-C",
                "site_code": "SITE-1803",
                "excess_units": 8.0,
            }
        ],
    )
    monkeypatch.setattr(odata_api, "stockout_ranked", lambda: [])

    headers = {"Authorization": _basic(ODATA_USER, ODATA_PASSWORD)}
    with TestClient(app) as client:
        response = client.get("/odata/Changes", headers=headers)
        assert response.status_code == 200
        value = response.json()["value"]
        assert [row["rank"] for row in value] == [1, 2]
        first, second = value
        assert first["money"] == 25.0
        assert first["notes"] == "demand up; lead time down"
        assert first["since"] == "2026-11-01"
        assert first["as_of"] == "2026-12-01"
        assert second["notes"] == ""

        response = client.get("/odata/Decisions", headers=headers)
        assert response.status_code == 200
        decision = response.json()["value"][0]
        assert decision["status"] == "applied"
        assert "decided_by" not in decision

        response = client.get("/odata/ExcessDecisions", headers=headers)
        assert response.status_code == 200
        excess = response.json()["value"][0]
        assert excess["status"] == "outstanding"
        assert excess["excess_units_now"] == 8.0

        response = client.get("/odata/StockoutDecisions", headers=headers)
        assert response.status_code == 200
        stockout = response.json()["value"][0]
        assert stockout["status"] == "applied"
        assert stockout["p_stockout_now"] is None

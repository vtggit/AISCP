"""The row layer of the OData feed: the row models and row flattening.

The pieces the /odata collection endpoints share: the row models the
sets' EntityTypes are built from (Forecast, Changes, Decisions,
ExcessDecisions and StockoutDecisions) and the flattening of the raw
rows the feed does not serve directly — the
``recommendation_changes`` row onto the Changes row and the current
planner, excess and stockout decisions onto the Decisions,
ExcessDecisions and StockoutDecisions rows, with each decision set's
``status`` rule.  The router (``app.api.odata``) imports back the
names it serves with.
"""

from datetime import date, datetime

from pydantic import BaseModel


class ForecastRow(BaseModel):
    """One item-site's one forecast bucket, as the feed exposes it.

    The properties ``GET /odata/Forecast`` exposes for one forecast
    bucket of one ``app.forecast.listing.forecast_rows`` row: the
    item-site's ``as_of``, ``demand_class`` and the winning
    ``method``, the bucket's 1-based ``period`` (1 to 12),
    ``bucket_start`` and ``bucket_end``, the statistical
    ``quantity`` — never changed by an override [rule: OVR-4] —
    beside the effective forecast's ``effective_quantity`` and
    ``override_days``, and ``backtest_mae`` the winning method's
    backtest MAE (null when no backtest ran).
    """

    item_code: str
    site_code: str
    as_of: date
    demand_class: str
    method: str
    period: int
    bucket_start: date
    bucket_end: date
    quantity: float
    effective_quantity: float
    override_days: int
    backtest_mae: float | None = None


class ChangesRow(BaseModel):
    """One item-site's reorder-point change row, flattened for the feed.

    The properties ``GET /odata/Changes`` exposes for one
    ``app.recommend.changes.recommendation_changes`` row: the 1-based
    ``rank`` in the order that function returns the rows (money at
    stake first), the CSV columns (``notes`` joined with ``"; "``, an
    empty string when there are none), the four ``contributions``
    values flattened onto ``demand_level``, ``demand_variability``,
    ``lead_time`` and ``lead_time_variability`` (null without them)
    and the ``inputs_then`` / ``inputs_now`` values flattened onto
    ``d_then``, ``d_now``, ``lt_then`` and ``lt_now`` (null without
    them).  ``unit_cost`` and ``money`` are doubles: a Decimal source
    value is converted with ``float()``, a missing value is null.
    """

    rank: int
    item_code: str
    site_code: str
    status_then: str
    status_now: str
    reorder_point_units_then: int | None = None
    reorder_point_units_now: int | None = None
    change_units: int | None = None
    primary_driver: str | None = None
    unit_cost: float | None = None
    money: float | None = None
    since: date
    as_of: date
    demand_level: float | None = None
    demand_variability: float | None = None
    lead_time: float | None = None
    lead_time_variability: float | None = None
    d_then: float | None = None
    d_now: float | None = None
    lt_then: float | None = None
    lt_now: float | None = None
    notes: list[str]


class DecisionRow(BaseModel):
    """One item-site's current planner decision, as the feed exposes it.

    The properties ``GET /odata/Decisions`` exposes for one item-site's
    current planner decision (the latest ``planner_decisions`` row by
    ``decided_at``, ``id`` breaking ties — the same row
    ``GET /api/drift/decisions`` reports as current): the decision
    kind, its ``status`` (``buffered`` for an accepted decision on an
    item-site the buffers manage, ``applied`` for an accepted
    decision whose item-site's current ``item_sites.reorder_point``
    is not null and within 1 of ``recommended_reorder_point_units``,
    ``outstanding`` for every other accepted decision, and the
    decision itself otherwise), the snapshot (``reason``,
    ``snooze_until``, ``as_of``,
    ``recommended_reorder_point_units``), ``reorder_point_at_decision``
    (the stored ``current_reorder_point``), ``erp_reorder_point`` (the
    item-site's current ``item_sites.reorder_point``, null when the
    item-site row is missing), ``money_at_stake`` and ``decided_at``.
    ``decided_by`` is not exposed.
    """

    item_code: str
    site_code: str
    decision: str
    status: str
    reason: str | None = None
    snooze_until: date | None = None
    as_of: date
    recommended_reorder_point_units: int
    reorder_point_at_decision: float | None = None
    erp_reorder_point: float | None = None
    money_at_stake: float | None = None
    decided_at: datetime


class ExcessDecisionRow(BaseModel):
    """One item-site's current excess decision, as the feed exposes it.

    The properties ``GET /odata/ExcessDecisions`` exposes for one
    item-site's current excess decision (the latest
    ``excess_decisions`` row by ``decided_at``, ``id`` breaking ties
    — the same row ``GET /api/excess/decisions`` reports as current):
    the decision kind and its ``action``, its ``status`` (``applied``
    for an accepted decision whose item-site is no longer in the
    current dead-and-excess rows or which ``stopped_in_erp`` names —
    an accepted ``stop_replenishing`` whose ERP levels are 0 or not
    set and with nothing on order — ``outstanding`` for every other
    accepted decision, and the decision itself otherwise), the
    snapshot (``reason``, ``snooze_until``, ``as_of``, ``category``),
    ``excess_units_at_decision`` (the stored ``excess_units``),
    ``excess_units_now`` (the item-site's current ``excess_units``
    from the dead-and-excess ranked rows, null when it is no longer
    listed) and ``money_tied_up`` (the stored value).  ``decided_by``
    is not exposed.
    """

    item_code: str
    site_code: str
    decision: str
    action: str | None = None
    status: str
    reason: str | None = None
    snooze_until: date | None = None
    as_of: date
    category: str
    excess_units_at_decision: float
    excess_units_now: float | None = None
    money_tied_up: float | None = None
    decided_at: datetime


class StockoutDecisionRow(BaseModel):
    """One item-site's current stockout decision, as the feed exposes it.

    The properties ``GET /odata/StockoutDecisions`` exposes for one
    item-site's current stockout decision (the latest
    ``stockout_decisions`` row by ``decided_at``, ``id`` breaking ties
    — the same row ``GET /api/stockout/decisions`` reports as
    current): the decision kind and its ``action``, its ``status``
    (``applied`` for an accepted decision whose item-site is no
    longer in the current stockout rows (``stockout_ranked()``),
    ``outstanding`` for every other accepted decision, and the
    decision itself otherwise), the snapshot (``reason``,
    ``snooze_until``, ``as_of``, ``category``),
    ``p_stockout_at_decision`` (the stored ``p_stockout``),
    ``p_stockout_now`` (the item-site's current ``p_stockout`` from
    the stockout ranked rows, null when it is no longer listed) and
    ``money_at_risk`` (the stored value).  ``decided_by`` is not
    exposed.
    """

    item_code: str
    site_code: str
    decision: str
    action: str | None = None
    status: str
    reason: str | None = None
    snooze_until: date | None = None
    as_of: date
    category: str
    p_stockout_at_decision: float
    p_stockout_now: float | None = None
    money_at_risk: float | None = None
    decided_at: datetime


def flatten_changes_row(row: dict, rank: int) -> dict:
    """One raw change row as the flat row the Changes set exposes.

    Carries the 1-based ``rank`` in the order
    ``recommendation_changes`` returned the rows (money at stake
    first); flattens ``contributions`` onto the four contribution
    properties and ``inputs_then`` / ``inputs_now`` onto
    ``d_then`` / ``d_now`` / ``lt_then`` / ``lt_now`` (null without
    them); converts ``unit_cost`` and ``money`` with ``float()``
    (null when absent); joins ``notes`` with ``"; "`` — an empty
    string, never null, when there are none, matching the flat CSV
    export column.
    """
    inputs_then = row.get("inputs_then")
    inputs_now = row.get("inputs_now")
    contributions = row.get("contributions")
    unit_cost = row.get("unit_cost")
    money = row.get("money")
    return {
        "rank": rank,
        "item_code": row["item_code"],
        "site_code": row["site_code"],
        "status_then": row["status_then"],
        "status_now": row["status_now"],
        "reorder_point_units_then": row.get("reorder_point_units_then"),
        "reorder_point_units_now": row.get("reorder_point_units_now"),
        "change_units": row.get("change_units"),
        "primary_driver": row.get("primary_driver"),
        "unit_cost": float(unit_cost) if unit_cost is not None else None,
        "money": float(money) if money is not None else None,
        "since": row["since"],
        "as_of": row["as_of"],
        "demand_level": (
            contributions.get("demand_level") if contributions is not None else None
        ),
        "demand_variability": (
            contributions.get("demand_variability")
            if contributions is not None
            else None
        ),
        "lead_time": (
            contributions.get("lead_time") if contributions is not None else None
        ),
        "lead_time_variability": (
            contributions.get("lead_time_variability")
            if contributions is not None
            else None
        ),
        "d_then": inputs_then.get("d") if inputs_then is not None else None,
        "d_now": inputs_now.get("d") if inputs_now is not None else None,
        "lt_then": inputs_then.get("lt") if inputs_then is not None else None,
        "lt_now": inputs_now.get("lt") if inputs_now is not None else None,
        "notes": "; ".join(str(note) for note in row.get("notes", ())),
    }


def _decision_status(
    decision: str,
    recommended_reorder_point_units: int,
    erp_reorder_point: float | None,
    buffered: bool = False,
) -> str:
    """The Decisions set's ``status`` for one current decision.

    ``buffered`` for an accepted decision on an item-site the buffers
    manage (``buffered`` true); ``applied`` for an accepted decision
    whose item-site's current ``item_sites.reorder_point`` is not
    null and within 1 of ``recommended_reorder_point_units``;
    ``outstanding`` for every other accepted decision (including one
    whose item-site row is missing); the decision itself for a
    dismissal or a snooze.
    """
    if decision != "accepted":
        return decision
    if buffered:
        return "buffered"
    if (
        erp_reorder_point is not None
        and abs(erp_reorder_point - recommended_reorder_point_units) <= 1
    ):
        return "applied"
    return "outstanding"


def flatten_decision_row(row: dict, buffered: bool = False) -> dict:
    """One current decision row as the flat row the Decisions set exposes.

    ``buffered`` — true when the item-site is one the buffers manage
    — makes an accepted decision's ``status`` ``buffered``.  Carries
    the decision kind and its ``status`` (``_decision_status``
    against the item-site's current ``erp_reorder_point``), the
    snapshot columns, ``reorder_point_at_decision`` (the stored
    ``current_reorder_point``), ``erp_reorder_point`` (the item-site's
    current ``item_sites.reorder_point``, null when the item-site row
    is missing) and ``money_at_stake`` / ``decided_at``.  The stored
    ``decided_by`` is dropped: it is not exposed by the feed.
    """
    recommended = row["recommended_reorder_point_units"]
    return {
        "item_code": row["item_code"],
        "site_code": row["site_code"],
        "decision": row["decision"],
        "status": _decision_status(
            row["decision"],
            recommended,
            row["erp_reorder_point"],
            buffered,
        ),
        "reason": row["reason"],
        "snooze_until": row["snooze_until"],
        "as_of": row["as_of"],
        "recommended_reorder_point_units": recommended,
        "reorder_point_at_decision": row["current_reorder_point"],
        "erp_reorder_point": row["erp_reorder_point"],
        "money_at_stake": row["money_at_stake"],
        "decided_at": row["decided_at"],
    }


def _excess_decision_status(
    decision: str, listed_now: bool, stopped: bool = False
) -> str:
    """The ExcessDecisions set's ``status`` for one current decision.

    ``applied`` for an accepted decision whose item-site is no longer
    in the current dead-and-excess rows or which ``stopped_in_erp``
    names — an accepted ``stop_replenishing`` whose ERP levels are 0
    or not set and with nothing on order — ``outstanding`` for every
    other accepted decision, and the decision itself for a dismissal
    or a snooze.
    """
    if decision != "accepted":
        return decision
    return "outstanding" if listed_now and not stopped else "applied"


def flatten_excess_decision_row(
    row: dict, ranked_by_key: dict, stopped: bool = False
) -> dict:
    """One current excess decision row as the flat row the
    ExcessDecisions set exposes.

    Carries the decision kind and its ``action``, its ``status``
    (``_excess_decision_status`` against the item-site's presence in
    the current dead-and-excess rows and whether ``stopped_in_erp``
    names it), the snapshot columns
    (``reason``, ``snooze_until``, ``as_of``, ``category``),
    ``excess_units_at_decision`` (the stored ``excess_units``),
    ``excess_units_now`` (the item-site's current ``excess_units``,
    null when it is no longer listed) and the stored
    ``money_tied_up`` / ``decided_at``.  The stored ``decided_by`` is
    dropped: it is not exposed by the feed.
    """
    ranked = ranked_by_key.get((row["item_code"], row["site_code"]))
    return {
        "item_code": row["item_code"],
        "site_code": row["site_code"],
        "decision": row["decision"],
        "action": row["action"],
        "status": _excess_decision_status(row["decision"], ranked is not None, stopped),
        "reason": row["reason"],
        "snooze_until": row["snooze_until"],
        "as_of": row["as_of"],
        "category": row["category"],
        "excess_units_at_decision": row["excess_units"],
        "excess_units_now": (ranked["excess_units"] if ranked is not None else None),
        "money_tied_up": row["money_tied_up"],
        "decided_at": row["decided_at"],
    }


def _stockout_decision_status(decision: str, listed_now: bool) -> str:
    """The StockoutDecisions set's ``status`` for one current decision.

    ``applied`` for an accepted decision whose item-site is no longer
    in the current stockout rows, ``outstanding`` for every other
    accepted decision, and the decision itself for a dismissal or a
    snooze.
    """
    if decision != "accepted":
        return decision
    return "outstanding" if listed_now else "applied"


def flatten_stockout_decision_row(row: dict, ranked_by_key: dict) -> dict:
    """One current stockout decision row as the flat row the
    StockoutDecisions set exposes.

    Carries the decision kind and its ``action``, its ``status``
    (``_stockout_decision_status`` against the item-site's presence in
    the current stockout rows), the snapshot columns (``reason``,
    ``snooze_until``, ``as_of``, ``category``),
    ``p_stockout_at_decision`` (the stored ``p_stockout``),
    ``p_stockout_now`` (the item-site's current ``p_stockout``, null
    when it is no longer listed) and the stored ``money_at_risk`` /
    ``decided_at``.  The stored ``decided_by`` is dropped: it is not
    exposed by the feed.
    """
    ranked = ranked_by_key.get((row["item_code"], row["site_code"]))
    return {
        "item_code": row["item_code"],
        "site_code": row["site_code"],
        "decision": row["decision"],
        "action": row["action"],
        "status": _stockout_decision_status(row["decision"], ranked is not None),
        "reason": row["reason"],
        "snooze_until": row["snooze_until"],
        "as_of": row["as_of"],
        "category": row["category"],
        "p_stockout_at_decision": row["p_stockout"],
        "p_stockout_now": ranked["p_stockout"] if ranked is not None else None,
        "money_at_risk": row["money_at_risk"],
        "decided_at": row["decided_at"],
    }

"""The request and response models of the recommendations router's routes.

The ten models of ``app.api.recommendations`` — the item-site's
current planning settings, the recommendation's formula inputs,
the other demand basis, the order quantity, the service level
source, the empirical reorder point, the recommendation itself,
and the intermittent impact row, summary and response — live
here; the router imports back the two its routes name, and the
drift router imports the order quantity and the service level
source.
"""

from datetime import date

from pydantic import BaseModel, Field, field_validator


class CurrentSettings(BaseModel):
    """The item-site's current planning settings from item_sites."""

    reorder_point: float | None = None
    safety_stock: float | None = None


class RecommendationInputs(BaseModel):
    """The inputs substituted into the recommendation formulas."""

    d: float
    sd_d: float
    lt: float
    sd_lt: float
    z: float
    service_level: float


class OtherBasis(BaseModel):
    """The reorder point the other demand basis would give.

    ``basis`` is ``"history"`` or ``"forecast"`` — the basis that is
    not the active one; the rest are that basis' exact results and
    inputs.
    """

    basis: str
    safety_stock: float
    reorder_point: float
    safety_stock_units: int
    reorder_point_units: int
    inputs: RecommendationInputs


class OrderQuantity(BaseModel):
    """The recommended order quantity of a recommendable item-site.

    ``basis`` is ``"eoq"`` (the economic order quantity from the
    item-site's ``unit_cost``, per-order cost and annual holding rate)
    or ``"assumed_30_days"`` (30 days of demand when the unit cost is
    absent or not positive); ``clamped`` is ``"min_cover"`` or
    ``"max_cover"`` when the quantity was clamped to 7 or 365 days of
    demand, else null. ``order_quantity`` is the exact float after
    clamping, ``order_quantity_units`` its whole-unit ceiling (at
    least 1) and ``cover_days`` the days of demand those units cover.
    ``recommended_max_units`` is the recommended reorder point in
    whole units plus ``order_quantity_units``; ``current_order_qty``
    and ``current_max_qty`` are the item-site's current ``order_qty``
    and ``max_qty`` from item_sites (null when absent).
    """

    basis: str
    clamped: str | None = None
    order_quantity: float
    order_quantity_units: int
    cover_days: float
    annual_demand: float
    order_cost: float
    holding_rate: float
    unit_cost: float | None = None
    arithmetic: str
    recommended_max_units: int
    current_order_qty: float | None = None
    current_max_qty: float | None = None


class ServiceLevelSource(BaseModel):
    """Where the recommendation's service level came from.

    ``abc_class`` is the item-site's ABC class (``"A"``, ``"B"`` or
    ``"C"``) when the ``replenishment.service_level_by_class`` switch
    is on and the item-site is classified, else null; ``source`` is
    ``"class"`` when the class' stored or default level was used,
    ``"single"`` when the single service level was (the switch off, or
    an unclassified item-site).
    """

    abc_class: str | None = None
    source: str = "single"


class EmpiricalReorderPoint(BaseModel):
    """The empirical lead-time demand reorder point of one item-site.

    The eleven keys of the
    ``app.recommend.empirical.empirical_reorder_point`` result: the
    service-level quantile of the overlapping lead-time-day demand
    spans of the pair's daily totals, from the demand row's
    ``daily_window_start`` to the as-of. ``window_days`` is the lead
    time in whole days, ``spans`` the number of overlapping spans and
    ``spans_with_demand`` how many of them are positive;
    ``reorder_point`` its whole-unit ``reorder_point_units``,
    ``mean_lead_time_demand`` the mean span total and
    ``safety_stock`` (with its whole-unit ``safety_stock_units``)
    ``max(0, reorder_point - mean_lead_time_demand)``.
    """

    method: str
    window_days: int
    spans: int
    spans_with_demand: int
    service_level: float
    reorder_point: float
    reorder_point_units: int
    mean_lead_time_demand: float
    safety_stock: float
    safety_stock_units: int
    arithmetic: str


class RecommendationResponse(BaseModel):
    """One item-site's reorder point recommendation.

    ``demand_basis`` names the basis (the ``replenishment.demand_basis``
    value) the other fields were built on; ``other_basis`` holds the
    other basis' reorder point and is null when the recommendation's
    status is not ``ok`` or the other basis does not exist.
    ``service_level_source`` names where the service level came from
    (the item-site's ABC class when the
    ``replenishment.service_level_by_class`` switch is on and the
    item-site is classified, else the single service level).
    ``on_hand_units`` is the item-site's ``on_hand`` quantity (0 when
    it has no on_hand row), ``on_order_units`` the sum of the item-site's
    open purchase lines' ``open_units`` (0 when none), ``unit_cost`` the
    ``unit_cost`` carried from the item_sites row (null when absent),
    ``source_system`` the ``source_system`` stored on the item_sites
    row (null when absent) and ``suggested_order_quantity``
    ``max(0, reorder_point_units - (on_hand_units + on_order_units))``
    for a recommendable item-site, null when the recommendation has no
    ``reorder_point_units`` (a stopped, excess-only or otherwise
    non-recommendable item-site). ``order_quantity`` is the
    item-site's recommended order quantity (an
    :class:`OrderQuantity`) for a recommendable item-site, null
    otherwise.  ``empirical_adopted`` is true when the item-site has
    a stored empirical adoption (one row of ``empirical_adoptions``
    for the pair) and false otherwise — an adopted item-site is
    recommended on its ``empirical`` reorder point with the
    ``replenishment.intermittent_recommendations`` switch off as on.

    ``signal_units`` is the item-site's counted demand signals' units
    over the lead-time window (0 when none, and 0 on a not-ok row)
    and ``reorder_point_before_signals_units`` the row's
    ``reorder_point_units`` before those units were added to
    ``reorder_point`` (null on a not-ok row).

    ``on_hand_units``, ``on_order_units`` and ``suggested_order_quantity``
    are strict whole units: a true ``int`` or null only. An integer-
    valued float or a ``Decimal`` is not a unit count and is rejected
    rather than coerced.
    """

    item_code: str
    site_code: str
    as_of: date
    status: str
    demand_class: str
    method: str
    notes: list[str]
    current: CurrentSettings
    delta_reorder_point: float | None = None
    safety_stock: float | None = None
    reorder_point: float | None = None
    safety_stock_units: int | None = None
    reorder_point_units: int | None = None
    signal_units: float = 0.0
    reorder_point_before_signals_units: int | None = None
    inputs: RecommendationInputs | None = None
    arithmetic: str | None = None
    demand_basis: str | None = None
    other_basis: OtherBasis | None = None
    on_hand_units: int | None = None
    on_order_units: int | None = None
    unit_cost: float | None = None
    source_system: str | None = None
    suggested_order_quantity: int | None = None
    order_quantity: OrderQuantity | None = None
    empirical: EmpiricalReorderPoint | None = None
    empirical_adopted: bool = False
    service_level_source: ServiceLevelSource = Field(
        default_factory=ServiceLevelSource,
    )

    @field_validator(
        "on_hand_units",
        "on_order_units",
        "reorder_point_before_signals_units",
        "suggested_order_quantity",
        mode="before",
    )
    @classmethod
    def _whole_units(cls, value: object) -> int | None:
        """Whole units only: a real ``int`` or null.

        A float (even one with an integer value) or a ``Decimal`` is
        not a unit count — the service layer computes ints, so anything
        else is a bug upstream and must not be silently coerced.
        """
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, int):
            raise ValueError("must be a whole number of units (int) or null")
        return value


class IntermittentImpactRow(BaseModel):
    """One intermittent or lumpy item-site's empirical reorder point
    impact, as served by ``GET /api/recommendations/intermittent-impact``.

    ``item_code`` and ``site_code`` name the item-site,
    ``demand_class`` the result's ``"intermittent"`` or ``"lumpy"``
    and ``unit_cost`` the unit cost carried from item_sites (null
    when absent). ``current_reorder_point`` the result's
    ``current.reorder_point`` (null when absent),
    ``empirical_reorder_point_units`` the
    ``empirical.reorder_point_units``,
    ``reorder_point_units_delta`` the empirical units minus the
    current reorder point (a null current counts as 0),
    ``dollar_delta`` that delta times the unit cost, null when the
    unit cost is absent or not positive, and ``adopted`` whether the
    item-site has a stored empirical adoption (the result's
    ``empirical_adopted``) — carried by the endpoint only when the
    ``recommendations_for_all`` call read the stored adoptions and
    absent from the row otherwise: a value the call did not read is
    not masked as false.
    """

    item_code: str
    site_code: str
    demand_class: str
    unit_cost: float | None = None
    current_reorder_point: float | None = None
    empirical_reorder_point_units: int
    reorder_point_units_delta: float
    dollar_delta: float | None = None
    adopted: bool = False


class IntermittentImpactSummary(BaseModel):
    """The summary of the empirical reorder point impact.

    ``item_sites`` the number of rows, ``current_value`` and
    ``empirical_value`` the sums of current reorder point times unit
    cost and of empirical units times unit cost over the rows with a
    positive unit cost (each rounded to cents), ``dollar_delta``
    ``empirical_value`` minus ``current_value``,
    ``item_sites_without_unit_cost`` the rows whose unit cost is
    absent, zero or negative and ``switch_on`` the stored or default
    value of the ``replenishment.intermittent_recommendations``
    switch.
    """

    item_sites: int
    current_value: float
    empirical_value: float
    dollar_delta: float
    item_sites_without_unit_cost: int
    switch_on: bool


class IntermittentImpactResponse(BaseModel):
    """The response of ``GET /api/recommendations/intermittent-impact``:
    the summary plus one row per intermittent or lumpy item-site whose
    ``empirical`` reorder point is not null, ordered by ``item_code``
    then ``site_code``.  The rows describe what the
    ``replenishment.intermittent_recommendations`` switch does, not
    whether it is on: the same rows are served with the switch on or
    off.
    """

    summary: IntermittentImpactSummary
    item_sites: list[IntermittentImpactRow]

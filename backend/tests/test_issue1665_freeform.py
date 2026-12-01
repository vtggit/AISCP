"""Issue #1665 proof: the pair-set predicate in the five pair-scoped
readers.

AC-1 — ``app.db.pairs.pair_in(item, site)`` is the predicate
``(item, site) IN (SELECT * FROM unnest(%s::text[], %s::text[]))``
and ``pair_params(pairs)`` is the pairs' item codes and site codes
as two lists, in the pairs' order.

AC-3 — the five readers each answer the same 60,000 distinct pairs,
none of them stored — ``SC-I00000`` through ``SC-I59999`` at site
``SC-S`` — without an error: ``counted_overrides`` and
``counted_signals`` map every pair to an empty list, both open-lines
repositories' ``list_latest`` answer an empty list, and
``demand_stats_for_all(date(2026, 11, 1), pairs)`` answers an empty
list.
"""

from datetime import date

from app.db.pairs import pair_in, pair_params
from app.forecast.overrides import counted_overrides
from app.forecast.signals import counted_signals
from app.repositories.open_purchase_lines_postgres_repository import (
    OpenPurchaseLinePostgresRepository,
)
from app.repositories.open_sales_lines_postgres_repository import (
    OpenSalesLinePostgresRepository,
)
from app.stats.demand import demand_stats_for_all

# 60,000 distinct pairs, none of them stored anywhere in the test
# database: SC-I00000 through SC-I59999 at the single site SC-S.
PAIRS = [(f"SC-I{index:05d}", "SC-S") for index in range(60000)]

# The AC-1 predicate string for the a.item_code / a.site_code columns.
EXPECTED_PREDICATE = (
    "(a.item_code, a.site_code) IN " "(SELECT * FROM unnest(%s::text[], %s::text[]))"
)


def test_issue1665_freeform():
    assert pair_in("a.item_code", "a.site_code") == EXPECTED_PREDICATE
    assert pair_params([("I1", "S1"), ("I2", "S2"), ("I1", "S2")]) == (
        ["I1", "I2", "I1"],
        ["S1", "S2", "S2"],
    )

    empty = {pair: [] for pair in PAIRS}
    assert counted_overrides(PAIRS) == empty
    assert counted_signals(PAIRS) == empty
    assert OpenSalesLinePostgresRepository().list_latest(pairs=PAIRS) == []
    assert OpenPurchaseLinePostgresRepository().list_latest(pairs=PAIRS) == []
    assert demand_stats_for_all(date(2026, 11, 1), pairs=PAIRS) == []

"""Issue #1674 proof: the projection setup groups its supply lines once.

``app.aggregate.projection._projection_setup`` groups its
``supply_lines`` by ``(item_code, site_code)`` in one pass and builds
each review's ``"lines"`` from that item-site's group, in the lines'
order in ``supply_lines`` — so the number of line reads no longer
grows with the item-sites times the lines.

The call reads no database: the setup's six reads are replaced on
``app.aggregate.projection`` — ``recommendations_for_all`` answering
300 "ok" recommendations (30 item-sites at each of 10 sites, each
with a ``unit_cost``, a ``reorder_point_units``, a ``method`` other
than the service-level method and ``inputs`` with ``d``, ``sd_d``,
``lt``, ``sd_lt``, ``z`` and ``service_level``), ``counted_signals``
and ``counted_overrides`` answering ``{}``, the on-hand read
answering ``[]``, the in-flight release read answering ``[]`` and the
open-purchase read answering 3000 lines — ten for every item-site but
the first, plus ten for an item-site no recommendation names —
interleaved so no item-site's lines sit next to each other.  Each
line is an instance of a ``dict`` subclass counting the reads of its
``"item_code"`` key.

Proved here, with the expectations worked out from plain copies of
the lines:

  * every review's ``"lines"`` equals the ``(promised_on,
    open_units)`` pairs of its item-site's lines, in their order in
    the list;
  * the first item-site's review carries ``[]`` (its item-site has no
    line);
  * the lines' ``"item_code"`` reads during the call total at most
    three per line — a scan per review would read it 300 times per
    line.
"""

from datetime import date, timedelta

import app.aggregate.projection as projection

SITES = [f"S{site:03d}" for site in range(10)]
ITEMS_PER_SITE = 30
LINES_PER_ITEM_SITE = 10
ITEM_SITES = [
    (f"ITEM-{site:03d}-{index:02d}", site_code)
    for site, site_code in enumerate(SITES)
    for index in range(ITEMS_PER_SITE)
]
# The item-site no recommendation names.
EXTRA_ITEM_SITE = ("ITEM-EXTRA", "S777")


class _CountingLine(dict):
    """An open-purchase line counting the reads of ``"item_code"``."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.item_code_reads = 0

    def __getitem__(self, key):
        if key == "item_code":
            self.item_code_reads += 1
        return super().__getitem__(key)


def _recommendations():
    recommendations = []
    for item_code, site_code in ITEM_SITES:
        recommendations.append(
            {
                "item_code": item_code,
                "site_code": site_code,
                "status": "ok",
                "unit_cost": 2.5,
                "reorder_point_units": 40.0,
                "method": "empirical",
                "inputs": {
                    "d": 1.5,
                    "sd_d": 0.5,
                    "lt": 12.0,
                    "sd_lt": 2.0,
                    "z": 1.64,
                    "service_level": 0.95,
                },
            }
        )
    return recommendations


def _lines():
    # Ten lines for every item-site but the first, plus ten for an
    # item-site no recommendation names, interleaved so no
    # item-site's lines sit next to each other.
    line_item_sites = ITEM_SITES[1:] + [EXTRA_ITEM_SITE]
    lines = []
    for round_ in range(LINES_PER_ITEM_SITE):
        for position, (item_code, site_code) in enumerate(line_item_sites):
            lines.append(
                _CountingLine(
                    item_code=item_code,
                    site_code=site_code,
                    open_units=position * 100 + round_ * 10 + 1,
                    promised_on=date.today() + timedelta(days=round_ * 7 + position),
                )
            )
    return lines


def test_issue1674_freeform(monkeypatch) -> None:
    lines = _lines()
    plain_lines = [dict(line) for line in lines]
    expected_by_key: dict[tuple[str, str], list[tuple]] = {}
    for plain in plain_lines:
        expected_by_key.setdefault((plain["item_code"], plain["site_code"]), []).append(
            (plain["promised_on"], float(plain["open_units"]))
        )

    def recommendations(as_of=None):
        return _recommendations()

    def counted(pairs):
        return {}

    monkeypatch.setattr(projection, "recommendations_for_all", recommendations)
    monkeypatch.setattr(projection, "counted_signals", counted)
    monkeypatch.setattr(projection, "counted_overrides", counted)
    monkeypatch.setattr(projection._on_hand_repo, "list_rows", lambda limit, offset: [])
    monkeypatch.setattr(projection._open_po_repo, "list_latest", lambda: lines)
    monkeypatch.setattr(projection, "_in_flight_release_lines", lambda as_of=None: [])

    for line in lines:
        line.item_code_reads = 0
    (
        _buckets,
        _month_index,
        site_reviews,
        _site_meta,
        _open_lines,
        _in_flight_lines,
    ) = projection._projection_setup(None, 3, None, None, None)

    first_item_code, first_site_code = ITEM_SITES[0]
    first_review = None
    for site_code in sorted(site_reviews):
        for review in site_reviews[site_code]:
            key = (review["item_code"], review["site_code"])
            assert review["lines"] == expected_by_key.get(key, [])
            if key == (first_item_code, first_site_code):
                first_review = review
    assert first_review is not None
    assert first_review["lines"] == []
    for line in lines:
        assert line.item_code_reads <= 3

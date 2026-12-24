"""Issue #2292 proof: the candidates' reason rounds lead time half up.

``list_ddmrp_candidates`` is called with stand-ins, for the four
names of ``app.api.ddmrp`` it reads, so the proof needs no stored
data: ``ddmrp_stat_context`` answers a fixed as-of date,
``abc_for_all`` answers seven "A" class item-sites at one site in
descending annual-value order, ``ddmrp_item_site_stats`` answers
each a "smooth" demand class, an ``adu`` of 10.0, ``dlt_source``
"suppliers" and its own ``dlt_days`` (16.76, 16.5, 16.49, 12.5,
7.0, 21.0 and 6.6), and ``_repo.list_all`` answers no stored
buffers.  The answer carries the stand-in's as-of date and the
first six item-sites, in order: their reasons read the lead time
rounded half up to a whole number (17, 17, 16, 13, 7 and 21 days)
while each row's ``dlt_days`` stays unrounded and its
``dlt_source`` stays "suppliers".  The 6.6-day item-site is not a
candidate, although it would read 7 days.
"""

from datetime import date
from types import SimpleNamespace

import app.api.ddmrp as ddmrp_module
from app.api.ddmrp import list_ddmrp_candidates

AS_OF = date(2026, 12, 24)
SITE = "SITE-2292"

# item_code -> (annual_value, dlt_days), in descending annual-value order.
POOL = {
    "ITEM-2292-1": (700.0, 16.76),
    "ITEM-2292-2": (600.0, 16.5),
    "ITEM-2292-3": (500.0, 16.49),
    "ITEM-2292-4": (400.0, 12.5),
    "ITEM-2292-5": (300.0, 7.0),
    "ITEM-2292-6": (200.0, 21.0),
    "ITEM-2292-7": (100.0, 6.6),
}


def test_issue2292_freeform(monkeypatch):
    monkeypatch.setattr(ddmrp_module, "ddmrp_stat_context", lambda: {"as_of": AS_OF})
    monkeypatch.setattr(
        ddmrp_module,
        "abc_for_all",
        lambda as_of: [
            {
                "item_code": item_code,
                "site_code": SITE,
                "abc_class": "A",
                "annual_value": annual_value,
            }
            for item_code, (annual_value, _dlt_days) in POOL.items()
        ],
    )

    def fake_stats(context, item_code, site_code):
        return {
            "demand_class": "smooth",
            "adu": 10.0,
            "dlt_days": POOL[item_code][1],
            "dlt_source": "suppliers",
        }

    monkeypatch.setattr(ddmrp_module, "ddmrp_item_site_stats", fake_stats)
    monkeypatch.setattr(ddmrp_module, "_repo", SimpleNamespace(list_all=lambda: []))

    answer = list_ddmrp_candidates()

    assert answer["as_of"] == AS_OF
    rows = answer["rows"]
    assert [row["item_code"] for row in rows] == [
        "ITEM-2292-1",
        "ITEM-2292-2",
        "ITEM-2292-3",
        "ITEM-2292-4",
        "ITEM-2292-5",
        "ITEM-2292-6",
    ]
    assert [row["reason"] for row in rows] == [
        "A class, 17-day lead time, smooth demand",
        "A class, 17-day lead time, smooth demand",
        "A class, 16-day lead time, smooth demand",
        "A class, 13-day lead time, smooth demand",
        "A class, 7-day lead time, smooth demand",
        "A class, 21-day lead time, smooth demand",
    ]
    assert [row["dlt_days"] for row in rows] == [
        16.76,
        16.5,
        16.49,
        12.5,
        7.0,
        21.0,
    ]
    for row in rows:
        assert row["site_code"] == SITE
        assert row["abc_class"] == "A"
        assert row["demand_class"] == "smooth"
        assert row["adu"] == 10.0
        assert row["dlt_source"] == "suppliers"
    assert "ITEM-2292-7" not in {row["item_code"] for row in rows}
    assert 6.6 not in {row["dlt_days"] for row in rows}

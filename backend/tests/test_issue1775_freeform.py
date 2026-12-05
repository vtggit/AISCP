"""Issue #1775 proof: the exception rows moved out of the router.

``app.inbox.rows`` holds the kind order, the title of every kind,
the two row models the sources build and the two date readings the
sources apply; ``app.inbox.erp`` holds the ERP rows: the open code
clashes, the reporting currency a stored value resolves to, the
stored source currencies that report in another and the cross-ERP
opportunities to move stock.  ``app.api.exceptions`` gathers the rows
and answers them, binding every moved name under the name it used to
have, so the router and its consumers see the same objects.  No
database.
"""

from datetime import UTC, date, datetime

import app.api.erp_currencies as erp_currencies
from app.api import exceptions
from app.inbox import erp, rows


def test_issue1775_freeform() -> None:
    # Where the code lives.
    for name in (
        "ExceptionProposal",
        "ExceptionRow",
        "as_date",
        "aware_utc",
    ):
        assert getattr(rows, name).__module__ == "app.inbox.rows", name
    for name in (
        "erp_code_clash_rows",
        "reporting_currency",
        "erp_currency_mismatch_rows",
        "cross_erp_opportunity_rows",
    ):
        assert getattr(erp, name).__module__ == "app.inbox.erp", name
    assert set(rows.KIND_ORDER) == set(rows.TITLES)

    # The router uses it.
    assert exceptions._KIND_ORDER is rows.KIND_ORDER
    assert exceptions._TITLES is rows.TITLES
    assert exceptions._as_date is rows.as_date
    assert exceptions._aware_utc is rows.aware_utc
    assert exceptions.ExceptionProposal is rows.ExceptionProposal
    assert exceptions.ExceptionRow is rows.ExceptionRow
    assert exceptions._erp_code_clash_rows is erp.erp_code_clash_rows
    assert exceptions._reporting_currency is erp.reporting_currency
    assert exceptions._erp_currency_mismatch_rows is erp.erp_currency_mismatch_rows
    assert exceptions._cross_erp_opportunity_rows is erp.cross_erp_opportunity_rows
    assert erp_currencies._reporting_currency is erp.reporting_currency

    # The date readings.
    assert rows.as_date(datetime(2026, 11, 30, 9, 15, 30)) == date(2026, 11, 30)
    assert rows.as_date(date(2026, 11, 30)) == date(2026, 11, 30)
    assert rows.as_date("2026-11-30T09:15:30") == date(2026, 11, 30)
    assert rows.as_date("not a date") is None
    assert rows.as_date(None) is None

    assert rows.aware_utc("2026-11-30T09:15:30") == datetime(
        2026, 11, 30, 9, 15, 30, tzinfo=UTC
    )
    assert rows.aware_utc(datetime(2026, 11, 30, 9, 15, 30)) == datetime(
        2026, 11, 30, 9, 15, 30, tzinfo=UTC
    )
    assert rows.aware_utc("not a timestamp") is None
    assert rows.aware_utc(1735600000) is None

    # The ERP rows.
    seen = datetime(2026, 11, 30, 10, 0, 0)
    clash_rows = erp.erp_code_clash_rows(
        [
            {
                "item_code": "A-1",
                "site_code": "S1",
                "held_by": "Acumatica",
                "refused_source": "Odoo",
                "first_seen_at": seen,
            }
        ]
    )
    assert len(clash_rows) == 1
    clash = clash_rows[0]
    assert clash.kind == "erp_code_clash"
    assert clash.severity == "high"
    assert clash.key == "erp_code_clash:Odoo:A-1/S1"
    assert clash.item_code == "A-1"
    assert clash.site_code == "S1"
    assert isinstance(clash.title, str) and clash.title
    assert isinstance(clash.detail, str) and clash.detail
    assert clash.view == "#/settings"
    assert clash.detected_on == date(2026, 11, 30)

    assert (
        erp.erp_code_clash_rows(
            [
                {
                    "item_code": 5,
                    "site_code": "S1",
                    "held_by": "Acumatica",
                    "refused_source": "Odoo",
                    "first_seen_at": seen,
                }
            ]
        )
        == []
    )
    assert erp.erp_code_clash_rows(["not a dict"]) == []

    key = erp.REPORTING_CURRENCY_KEY
    assert erp.reporting_currency({key: "eur"}) == "EUR"
    assert erp.reporting_currency(None) == "USD"
    assert erp.reporting_currency({key: "XYZ"}) == "USD"

    mismatch_rows = erp.erp_currency_mismatch_rows(
        [{"source_system": "Odoo", "currency_code": " eur ", "seen_at": seen}],
        "usd",
    )
    assert len(mismatch_rows) == 1
    mismatch = mismatch_rows[0]
    assert mismatch.key == "erp_currency_mismatch:Odoo:EUR"
    assert "EUR" in mismatch.detail and "USD" in mismatch.detail
    assert (
        erp.erp_currency_mismatch_rows(
            [{"source_system": "Odoo", "currency_code": "usd", "seen_at": seen}], "usd"
        )
        == []
    )
    assert (
        erp.erp_currency_mismatch_rows(
            [{"source_system": "Odoo", "currency_code": "eur"}], "usd"
        )
        == []
    )
    assert (
        erp.erp_currency_mismatch_rows(
            [{"currency_code": "eur", "seen_at": seen}], "usd"
        )
        == []
    )

    opportunity_row = {
        "opportunity": True,
        "source_code": "A-1",
        "target_code": "B-2",
        "short_side": 0,
        "excess_side": 1,
        "suggested_move_units": 1200,
        "sides": [
            {"source_system": "acumatica", "item_code": "A-1"},
            {"source_system": "odoo", "item_code": "B-2"},
        ],
    }
    opportunity_rows = erp.cross_erp_opportunity_rows(
        {"as_of": seen, "rows": [opportunity_row]}
    )
    assert len(opportunity_rows) == 1
    opportunity = opportunity_rows[0]
    assert "Acumatica" in opportunity.detail
    assert "Odoo" in opportunity.detail
    assert "Up to 1,200 units could move." in opportunity.detail
    assert (
        erp.cross_erp_opportunity_rows(
            {"as_of": seen, "rows": [dict(opportunity_row, opportunity=False)]}
        )
        == []
    )
    assert (
        erp.cross_erp_opportunity_rows(
            {"as_of": seen, "rows": [dict(opportunity_row, short_side=True)]}
        )
        == []
    )
    assert erp.cross_erp_opportunity_rows({"rows": [opportunity_row]}) == []
    assert erp.cross_erp_opportunity_rows("not an answer") == []

"""A dismissed stockout decision answers its Exceptions rows.

The ranked stockout list, the buffer plan and the expedite list are
replaced with stand-ins whose chances are exact, while the stockout
decisions, the first-seen dates and the acknowledgements are real
database state exercised through the API.  Each independent scenario
uses its own item-site, so decisions and first-seen records cannot
leak between them; only the lapse sequence reuses the dismissed
item-site.

The dismissed item is dismissed at a chance of 0.5915 and also has a
critical buffer and a late order: its stockout row carries the
dismissed proposal, the buffer and late rows carry none, an accepted
row keeps its earlier text, and snoozed, undecided and
day-before-first-seen rows carry none.  Moving the current chance
to 0.6914 still answers and keeps the Work queue's row out, to
0.6915 and to 0.95 it answers nothing and the Work queue lists the
row again, to 0.6 it answers again, and a second dismissal at 0.95
answers from then on, including as an at-risk row at 0.35.  An
acknowledged dismissed row counts as proposed.
"""

from datetime import UTC, date, datetime, timedelta

import app.api.exceptions as exceptions_api
import app.api.stockout as stockout_api
import app.api.stockout_decisions as stockout_decisions_api
from app.api.exceptions import capture_exception_first_seen
from app.inbox.rows import ExceptionRow

SITE = "SITE-2227"
DISM = "W2227-DISM"
ACC = "W2227-ACC"
SNO = "W2227-SNO"
UNDEC = "W2227-UNDEC"
LATE = "W2227-LATE"
FIRST_REASON = "Sells in summer only"
SECOND_REASON = "Still sells in summer only"
EXPEDITE_KEY = "expedite_late:PO-2227-DISM/1"
BUFFER_KEY = f"buffer_critical:{DISM}/{SITE}"

# The fifteen keys every row of the triage list answers without a
# proposal, and the one key it gains with one.
TODAY_ROW_KEYS = {
    "kind",
    "severity",
    "key",
    "item_code",
    "site_code",
    "title",
    "detail",
    "view",
    "detected_on",
    "acknowledged",
    "acknowledged_by_name",
    "acknowledged_at",
    "snooze_until",
    "first_seen_on",
    "new",
}


class _Ranked:
    """The stand-in ranked stockout list, with mutable chances."""

    def __init__(self, as_of: date) -> None:
        self.as_of = as_of
        self.entries: dict[str, dict] = {}

    def add(self, item: str, p_stockout: float = 0.5915) -> None:
        self.entries[item] = {"category": "likely", "p_stockout": p_stockout}

    def set(
        self, item: str, p_stockout: float | None = None, category: str | None = None
    ) -> None:
        if p_stockout is not None:
            self.entries[item]["p_stockout"] = p_stockout
        if category is not None:
            self.entries[item]["category"] = category

    def __call__(self, as_of: date | None = None) -> list[dict]:
        rows = []
        for rank, (item, entry) in enumerate(self.entries.items(), start=1):
            rows.append(
                {
                    "rank": rank,
                    "category": entry["category"],
                    "item_code": item,
                    "site_code": SITE,
                    "on_hand_units": 1.0,
                    "open_supply_units": 0.0,
                    "open_supply_due_by": None,
                    "unit_cost": None,
                    "lead_time_days": 5.0,
                    "lead_time_demand": 10.0,
                    "p_stockout": entry["p_stockout"],
                    "days_of_cover": 1.0,
                    "projected_stockout_on": self.as_of + timedelta(days=7),
                    "recommended_reorder_point_units": 10,
                    "expected_units_short": 1.0,
                    "money_at_risk": None,
                    "as_of": self.as_of,
                    "notes": [],
                    "arithmetic": "stand-in",
                }
            )
        return rows


def test_issue2227_freeform(client, admin_headers, monkeypatch) -> None:
    today = datetime.now(UTC).date()
    first_seen = today - timedelta(days=1)
    tomorrow = today + timedelta(days=1)
    ranked = _Ranked(first_seen)
    for item in (DISM, ACC, SNO, UNDEC):
        ranked.add(item)

    def ddmrp_source():
        return first_seen, [
            {
                "item_code": DISM,
                "site_code": SITE,
                "on_hand": 1.0,
                "on_hand_pct_of_red": 10.0,
                "on_hand_status": "critical",
            }
        ]

    def expedite_source():
        return {
            "as_of": ranked.as_of.isoformat(),
            "lines": [
                {
                    "order_nbr": "PO-2227-DISM",
                    "line_nbr": 1,
                    "item_code": DISM,
                    "site_code": SITE,
                    "open_units": 10.0,
                    "days_late": 2,
                    "reasons": ["late"],
                }
            ],
        }

    # The mocked ranked list is installed before the first decision
    # POST, at 0.5915 for every item it holds.
    monkeypatch.setattr(exceptions_api, "stockout_ranked", ranked)
    monkeypatch.setattr(exceptions_api, "_ddmrp_source", ddmrp_source)
    monkeypatch.setattr(exceptions_api, "expedite_list", expedite_source)
    monkeypatch.setattr(stockout_decisions_api, "stockout_ranked", ranked)
    monkeypatch.setattr(stockout_api, "stockout_ranked", ranked)

    def post_decision(item: str, body: dict) -> dict:
        response = client.post(
            "/api/stockout/decisions",
            json={"item_code": item, "site_code": SITE, **body},
            headers=admin_headers,
        )
        assert response.status_code == 201, response.text
        return response.json()

    def exceptions_with_proposals() -> dict:
        response = client.get("/api/exceptions", params={"include_proposal": "true"})
        assert response.status_code == 200, response.text
        return response.json()

    def row_by_key(body: dict, key: str) -> dict:
        return next(row for row in body["rows"] if row["key"] == key)

    def queue_rows(include_decided: bool = False) -> list[dict]:
        response = client.get(
            "/api/stockout",
            params={
                "limit": 100,
                "include_decided": "true" if include_decided else "false",
            },
        )
        assert response.status_code == 200, response.text
        return response.json()

    def queue_has(item: str, include_decided: bool = False) -> bool:
        return any(
            row["item_code"] == item and row["site_code"] == SITE
            for row in queue_rows(include_decided)
        )

    def dismissed_proposal(decision: dict, reason: str) -> dict:
        decided_at = datetime.fromisoformat(decision["decided_at"])
        return {
            "record_kind": "stockout_decision",
            "record_id": decision["id"],
            "decision": "dismissed",
            "action": None,
            "recorded_by_name": "admin",
            "reason": (
                "This item-site's stockout decision, dismissed on "
                f"{decided_at.date().isoformat()} with the reason "
                f'"{reason}".'
            ),
        }

    def check_dismissed(body: dict, key: str, decision: dict, reason: str) -> None:
        proposal = row_by_key(body, key)["proposal"]
        assert proposal is not None
        for field, expected in dismissed_proposal(decision, reason).items():
            assert proposal[field] == expected
        assert datetime.fromisoformat(
            proposal["recorded_at"]
        ) == datetime.fromisoformat(decision["decided_at"])

    # First-seen days, from the real capture, before the decisions.
    captured = capture_exception_first_seen()
    assert captured["captured_on"] == first_seen.isoformat()

    first_dismissal = post_decision(
        DISM, {"decision": "dismissed", "reason": FIRST_REASON}
    )
    assert first_dismissal["decision"] == "dismissed"
    assert first_dismissal["p_stockout"] == 0.5915

    accepted = post_decision(ACC, {"decision": "accepted", "action": "expedite"})
    assert accepted["decision"] == "accepted"
    assert accepted["p_stockout"] == 0.5915

    post_decision(
        SNO,
        {
            "decision": "snoozed",
            "snooze_until": (today + timedelta(days=7)).isoformat(),
        },
    )

    # The day-before item: its decision is recorded first, and only
    # then is it first seen, the next day.
    ranked.add(LATE)
    late_decision = post_decision(
        LATE, {"decision": "dismissed", "reason": "Too early to act"}
    )
    assert late_decision["p_stockout"] == 0.5915
    ranked.as_of = tomorrow
    captured_late = capture_exception_first_seen()
    assert captured_late["captured_on"] == tomorrow.isoformat()
    ranked.as_of = first_seen

    # The chance is private state, never a field, a schema property
    # or a key of a serialized row.
    assert "p_stockout" not in ExceptionRow.model_fields
    assert "_p_stockout" not in ExceptionRow.model_fields
    schema_properties = ExceptionRow.model_json_schema()["properties"]
    assert "p_stockout" not in schema_properties
    assert "_p_stockout" not in schema_properties

    plain = client.get("/api/exceptions")
    assert plain.status_code == 200, plain.text
    assert all(set(row) == TODAY_ROW_KEYS for row in plain.json()["rows"])

    body = exceptions_with_proposals()
    assert all(set(row) == TODAY_ROW_KEYS | {"proposal"} for row in body["rows"])

    # The dismissed stockout carries the whole proposal; the buffer
    # and the late order for the same item carry none.
    check_dismissed(
        body, f"stockout_likely:{DISM}/{SITE}", first_dismissal, FIRST_REASON
    )
    assert row_by_key(body, BUFFER_KEY)["proposal"] is None
    assert row_by_key(body, EXPEDITE_KEY)["proposal"] is None

    # The accepted row keeps its earlier text.
    accepted_proposal = row_by_key(body, f"stockout_likely:{ACC}/{SITE}")["proposal"]
    assert accepted_proposal is not None
    assert accepted_proposal["record_kind"] == "stockout_decision"
    assert accepted_proposal["record_id"] == accepted["id"]
    assert accepted_proposal["decision"] == "accepted"
    assert accepted_proposal["action"] == "expedite"
    assert accepted_proposal["recorded_by_name"] == "admin"
    assert datetime.fromisoformat(
        accepted_proposal["recorded_at"]
    ) == datetime.fromisoformat(accepted["decided_at"])
    accepted_date = datetime.fromisoformat(accepted["decided_at"]).date().isoformat()
    assert accepted_proposal["reason"] == (
        "This item-site's stockout decision, accepted on "
        f"{accepted_date}, already chose to speed up an open order."
    )

    assert row_by_key(body, f"stockout_likely:{SNO}/{SITE}")["proposal"] is None
    assert row_by_key(body, f"stockout_likely:{UNDEC}/{SITE}")["proposal"] is None
    late_row = row_by_key(body, f"stockout_likely:{LATE}/{SITE}")
    assert late_row["first_seen_on"] == tomorrow.isoformat()
    assert late_row["proposal"] is None

    # Lapse against the first dismissal, at 0.5915: just under the
    # threshold the row is still answered and hidden from the queue.
    ranked.set(DISM, p_stockout=0.6914)
    check_dismissed(
        exceptions_with_proposals(),
        f"stockout_likely:{DISM}/{SITE}",
        first_dismissal,
        FIRST_REASON,
    )
    assert not queue_has(DISM)
    decided_row = next(
        row for row in queue_rows(include_decided=True) if row["item_code"] == DISM
    )
    assert decided_row["decision_lapsed"] is False

    # At the threshold, and beyond it, it is not answered and the
    # queue lists it again.
    for chance in (0.6915, 0.95):
        ranked.set(DISM, p_stockout=chance)
        assert (
            row_by_key(exceptions_with_proposals(), f"stockout_likely:{DISM}/{SITE}")[
                "proposal"
            ]
            is None
        )
        assert queue_has(DISM)
        decided_row = next(
            row for row in queue_rows(include_decided=True) if row["item_code"] == DISM
        )
        assert decided_row["decision_lapsed"] is True

    # Back under the threshold it answers again, and an acknowledged
    # dismissed row counts as proposed.
    ranked.set(DISM, p_stockout=0.6)
    check_dismissed(
        exceptions_with_proposals(),
        f"stockout_likely:{DISM}/{SITE}",
        first_dismissal,
        FIRST_REASON,
    )
    assert not queue_has(DISM)
    acked = client.put(
        "/api/exceptions/ack",
        json={"key": f"stockout_likely:{DISM}/{SITE}"},
        headers=admin_headers,
    )
    assert acked.status_code == 200, acked.text
    counts = client.get("/api/exceptions/proposals")
    assert counts.status_code == 200, counts.text
    counts_body = counts.json()
    assert counts_body["acknowledged"] == 1
    assert counts_body["proposed"] == 1
    assert counts_body["without_proposal"] == 0
    assert counts_body["by_kind"]["stockout_likely"] == {
        "acknowledged": 1,
        "proposed": 1,
    }
    acked_row = row_by_key(
        exceptions_with_proposals(), f"stockout_likely:{DISM}/{SITE}"
    )
    assert acked_row["acknowledged"] is True
    assert acked_row["proposal"] is not None

    # The chance is switched to 0.95 only immediately before the
    # second dismissal, whose snapshot is the one that answers.
    ranked.set(DISM, p_stockout=0.95)
    second_dismissal = post_decision(
        DISM, {"decision": "dismissed", "reason": SECOND_REASON}
    )
    assert second_dismissal["p_stockout"] == 0.95
    check_dismissed(
        exceptions_with_proposals(),
        f"stockout_likely:{DISM}/{SITE}",
        second_dismissal,
        SECOND_REASON,
    )
    assert not queue_has(DISM)

    # Still answered as an at-risk row at 0.35, against the second
    # dismissal.
    ranked.set(DISM, p_stockout=0.35, category="at_risk")
    check_dismissed(
        exceptions_with_proposals(),
        f"stockout_at_risk:{DISM}/{SITE}",
        second_dismissal,
        SECOND_REASON,
    )
    assert not queue_has(DISM)

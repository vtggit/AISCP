"""Issue #1738 proof: the excess, drift and stockout list routes share
one row helper set from app.api.queue_rows.

The shared names — for each of the three routers, the private
``_item_descriptions`` is the same function object as
``queue_rows.item_descriptions`` and the private ``_decision_hides_row``
the same as ``queue_rows.decision_hides_row`` (so a caller or a test
patching the router's private name reaches the shared body).

The rule, with a pinned UTC date as today — no decision: the row stays
listed (false); a dismissal that has not lapsed hides it (true); a
lapsed dismissal stays listed (false); a snooze until tomorrow hides it
(true); a snooze until today stays listed (false); a snooze with no
date stays listed (false); an acceptance stays listed (false).
"""

from datetime import UTC, date, datetime, timedelta

import app.api.drift as drift_api
import app.api.excess as excess_api
import app.api.queue_rows as queue_rows
import app.api.stockout as stockout_api

# The UTC date the rule is judged against, pinned so "today" and
# "tomorrow" hold no matter when the proof runs.
TODAY = date(2026, 6, 1)


class _PinnedDatetime(datetime):
    """A datetime whose ``now`` answers the pinned UTC date, so the
    snooze rule's comparison date is fixed for the proof."""

    @classmethod
    def now(cls, tz=None):
        return datetime(TODAY.year, TODAY.month, TODAY.day, 12, tzinfo=UTC)


def test_issue1738_freeform(monkeypatch) -> None:
    # -- The shared names: each router's private helpers are the shared
    #    ones, not local copies.
    for router in (drift_api, excess_api, stockout_api):
        assert router._item_descriptions is queue_rows.item_descriptions
        assert router._decision_hides_row is queue_rows.decision_hides_row

    # -- The bodies live once, in queue_rows: the shared functions are
    #    defined in that module, and the routers' private names are the
    #    shared functions themselves, so no per-router copy of the rule
    #    or of the descriptions read exists.
    assert queue_rows.decision_hides_row.__module__ == "app.api.queue_rows"
    assert queue_rows.item_descriptions.__module__ == "app.api.queue_rows"
    assert excess_api._decision_hides_row is queue_rows.decision_hides_row
    assert drift_api._item_descriptions is queue_rows.item_descriptions

    # -- The rule, with the pinned UTC date as today. -------------------
    monkeypatch.setattr(queue_rows, "datetime", _PinnedDatetime)
    hides = queue_rows.decision_hides_row
    # The stored decisions carry snooze_until as a date, as here.
    tomorrow = TODAY + timedelta(days=1)
    # No decision: the row stays listed.
    assert hides(None, False) is False
    # A dismissal hides its row while it has not lapsed ...
    assert hides({"decision": "dismissed"}, False) is True
    # ... and a lapsed dismissal stays listed.
    assert hides({"decision": "dismissed"}, True) is False
    # A snooze until tomorrow hides its row ...
    assert hides({"decision": "snoozed", "snooze_until": tomorrow}, False) is True
    # ... but a snooze until today stays listed.
    assert hides({"decision": "snoozed", "snooze_until": TODAY}, False) is False
    # A snooze with no date never hides.
    assert hides({"decision": "snoozed", "snooze_until": None}, False) is False
    # An acceptance never hides.
    assert hides({"decision": "accepted"}, False) is False

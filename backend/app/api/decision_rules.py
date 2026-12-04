"""Shared business rules for the decisions routers' bodies.

``check_decision_body`` carries the checks the planner, excess and
stockout routers each apply to their POST body before a decision is
stored: the NUL-byte guard on the caller-controlled text, the action
rules, the dismissed-decision reason, and the snooze_until rules.  It
raises ``ValueError`` for the first rule the body breaks, so a
rejected body answers 422 in FastAPI's HTTPValidationError envelope.
"""

from datetime import date, timedelta

_NUL = chr(0)


def check_decision_body(body, max_snooze_days: int) -> None:
    """Raise ``ValueError`` for the first rule the decision body
    breaks.  ``max_snooze_days`` is the queue's snooze horizon; the
    action rules apply only to the bodies whose model has an
    ``action`` field — the planner's body has none, so it never
    carries an action.
    """
    for value in (body.item_code, body.site_code, body.reason):
        if value is not None and _NUL in value:
            raise ValueError("must not contain NUL bytes")
    if "action" in type(body).model_fields:
        if body.decision == "accepted" and body.action is None:
            raise ValueError("an accepted decision requires an action")
        if body.decision != "accepted" and body.action is not None:
            raise ValueError("action is only valid for an accepted decision")
    if body.decision == "dismissed" and (
        body.reason is None or not body.reason.strip()
    ):
        raise ValueError("a dismissed decision requires a non-blank reason")
    if body.decision == "snoozed" and body.snooze_until is None:
        raise ValueError("a snoozed decision requires snooze_until")
    if body.decision != "snoozed" and body.snooze_until is not None:
        raise ValueError("snooze_until is only valid for a snoozed decision")
    if body.snooze_until is not None:
        today = date.today()
        if body.snooze_until <= today:
            raise ValueError("snooze_until must be after today")
        if body.snooze_until > today + timedelta(days=max_snooze_days):
            raise ValueError(
                f"snooze_until must be at most {max_snooze_days} days after today"
            )
    return None

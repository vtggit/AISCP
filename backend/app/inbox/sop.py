"""The S&OP row of the exceptions triage list.

The one S&OP sign-off-due row, when the current month carries no
stored sign-off and the current server date's day of the month is
at or above the ``SOP_SIGNOFF_DAY_KEY`` setting's day
(``sop_signoff_due_rows``) — plus the setting key itself.  The row
takes the current server date as the keyword-only ``today`` argument
and reads no clock itself.  ``app.api.exceptions`` gathers the row
and answers it.
"""

import math
from datetime import date

from app.ddmrp.zones import setting_value
from app.inbox.rows import TITLES, ExceptionRow, as_date

# The exceptions.sop_signoff_day system setting: the day of the
# month at or above which the current month's missing S&OP
# sign-off appears in the exceptions inbox (a missing or
# out-of-range stored value falls back to the registry default).
SOP_SIGNOFF_DAY_KEY = "exceptions.sop_signoff_day"


def sop_signoff_due_rows(
    newest_rows: list[dict],
    current_month_latest: dict | None,
    stored_settings: dict | None,
    *,
    today: date,
) -> list[ExceptionRow]:
    """The one S&OP sign-off-due row, when it is due.

    ``newest_rows`` is the one ``list_newest(limit=1)`` read of the
    call (the newest stored sign-off of any month, empty while none
    is stored) and ``current_month_latest`` the one
    ``latest_for_month`` read (the newest stored sign-off of the
    current month, the "YYYY-MM" of ``today``, the review month
    ``GET /api/sop/review`` uses, or None when the month carries
    none).  The row is yielded only when all of these hold: at least
    one sign-off of any month exists, the current month has none, and
    ``today``'s day of the month is at least the
    ``exceptions.sop_signoff_day`` system setting (default 10) — a
    missing or out-of-range stored value falls back to the registry
    default, as the other settings do.  The row is kind
    "sop_signoff_due" (medium), the key "sop_signoff_due:<month>"
    (``today``'s month), ``item_code`` and ``site_code`` null, title
    "S&OP sign-off due", the detail "<month> has not been signed
    off. The last sign-off was for <the newest row's month> on <the
    date of its created_at>." and view "#/sop", ``detected_on`` the
    date in ``today``'s month whose day is the first whole day at or
    above the setting — the setting itself for a whole-day value, the
    first due day for a fractional one (the comparison is made
    against the stored value as-is, never a truncated whole day).
    Nothing here can raise on a hostile row (never a 500).
    """
    if not newest_rows or current_month_latest is not None:
        return []
    newest = newest_rows[0]
    if not isinstance(newest, dict):
        return []
    due_day = setting_value(stored_settings, SOP_SIGNOFF_DAY_KEY)
    if today.day < due_day:
        return []
    month = today.strftime("%Y-%m")
    last_month = newest.get("month")
    if not isinstance(last_month, str):
        last_month = "an unknown month"
    created_on = as_date(newest.get("created_at"))
    created_text = "an unknown date" if created_on is None else created_on.isoformat()
    return [
        ExceptionRow(
            kind="sop_signoff_due",
            severity="medium",
            key=f"sop_signoff_due:{month}",
            item_code=None,
            site_code=None,
            title=TITLES["sop_signoff_due"],
            detail=(
                f"{month} has not been signed off. "
                f"The last sign-off was for {last_month} "
                f"on {created_text}."
            ),
            view="#/sop",
            detected_on=date(today.year, today.month, math.ceil(due_day)),
        )
    ]

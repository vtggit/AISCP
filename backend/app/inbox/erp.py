"""The ERP rows of the exceptions triage list.

The rows the ERP sources build: one per open code clash
(``erp_code_clash_rows``), the reporting currency a stored value
resolves to (``reporting_currency``, read from the
``REPORTING_CURRENCY_KEY`` setting), one per stored source currency
that reports in another (``erp_currency_mismatch_rows``) and the
cross-ERP opportunities to move stock (``cross_erp_opportunity_rows``).
``app.api.exceptions`` gathers the rows and answers them.
"""

from app.inbox.rows import TITLES, ExceptionRow, as_date
from app.settings.registry import get_setting

REPORTING_CURRENCY_KEY = "erp.reporting_currency"


def erp_code_clash_rows(clash_rows: list[dict]) -> list[ExceptionRow]:
    """The erp_code_clash rows of the open clash pairs.

    One row per open row of ``erp_code_clashes`` (``resolved_at``
    still null, the most recently seen first, then by ``id`` — the
    order of the one ``list_open`` read): kind "erp_code_clash"
    (high), the key
    "erp_code_clash:<refused_source>:<item_code>/<site_code>", the
    clash's ``item_code`` and ``site_code``, title "Same codes in
    two ERPs", the detail "<item_code> at <site_code> is held by
    <held_by>, so <refused_source> rows for it are not loaded.",
    view "#/settings" and ``detected_on`` the date of
    ``first_seen_at``.  A row whose codes are not strings or whose
    ``first_seen_at`` carries no date contributes nothing — nothing
    here can raise on a hostile row (never a 500).
    """
    rows: list[ExceptionRow] = []
    for clash in clash_rows:
        if not isinstance(clash, dict):
            continue
        item_code = clash.get("item_code")
        site_code = clash.get("site_code")
        held_by = clash.get("held_by")
        refused_source = clash.get("refused_source")
        if (
            not isinstance(item_code, str)
            or not isinstance(site_code, str)
            or not isinstance(held_by, str)
            or not isinstance(refused_source, str)
        ):
            continue
        detected_on = as_date(clash.get("first_seen_at"))
        if detected_on is None:
            continue
        rows.append(
            ExceptionRow(
                kind="erp_code_clash",
                severity="high",
                key=f"erp_code_clash:{refused_source}:{item_code}/{site_code}",
                item_code=item_code,
                site_code=site_code,
                title=TITLES["erp_code_clash"],
                detail=(
                    f"{item_code} at {site_code} is held by {held_by}, "
                    f"so {refused_source} rows for it are not loaded."
                ),
                view="#/settings",
                detected_on=detected_on,
            )
        )
    return rows


def reporting_currency(stored_settings: dict | None) -> str:
    """The ``erp.reporting_currency`` setting for one call: the stored
    value when it is one of the allowed currencies — compared ignoring
    case, so a stored "usd" reads as "USD" — else the registry
    default: the currency every ERP is assumed to report in."""
    setting = get_setting(REPORTING_CURRENCY_KEY)
    allowed = tuple(value.upper() for value in (setting.allowed or ()))
    stored = (stored_settings or {}).get(REPORTING_CURRENCY_KEY)
    if isinstance(stored, str):
        candidate = stored.strip().upper()
        if candidate in allowed:
            return candidate
    return str(setting.default) if setting is not None else "USD"


def erp_currency_mismatch_rows(
    currency_rows: list[dict], reporting_currency: str
) -> list[ExceptionRow]:
    """The erp_currency_mismatch rows of the stored currency codes.

    One row per stored row of ``erp_source_currencies`` whose
    ``currency_code`` differs from *reporting_currency* ignoring
    case: kind "erp_currency_mismatch" (high), the key
    "erp_currency_mismatch:<source_system>:<currency_code>",
    ``item_code`` and ``site_code`` null, title "ERP reports in
    another currency", the detail "<source_system> reports in
    <currency_code>, but values are added up as <setting>. AIERP does
    not convert currencies.", view "#/settings" and ``detected_on``
    the date of ``seen_at``.  A row whose fields are not strings or
    whose ``seen_at`` carries no date contributes nothing — nothing
    here can raise on a hostile row (never a 500).
    """
    rows: list[ExceptionRow] = []
    expected = reporting_currency.upper()
    for currency in currency_rows:
        if not isinstance(currency, dict):
            continue
        source_system = currency.get("source_system")
        code = currency.get("currency_code")
        if not isinstance(source_system, str) or not isinstance(code, str):
            continue
        code = code.strip().upper()
        if not code or code == expected:
            continue
        detected_on = as_date(currency.get("seen_at"))
        if detected_on is None:
            continue
        rows.append(
            ExceptionRow(
                kind="erp_currency_mismatch",
                severity="high",
                key=f"erp_currency_mismatch:{source_system}:{code}",
                item_code=None,
                site_code=None,
                title=TITLES["erp_currency_mismatch"],
                detail=(
                    f"{source_system} reports in {code}, but values "
                    f"are added up as {expected}. AIERP does not "
                    "convert currencies."
                ),
                view="#/settings",
                detected_on=detected_on,
            )
        )
    return rows


def cross_erp_opportunity_rows(answer: dict) -> list[ExceptionRow]:
    """The cross_erp_opportunity rows of the cross-ERP comparison.

    One row per answer row whose ``opportunity`` is true: kind
    "cross_erp_opportunity" (medium), the key
    "cross_erp_opportunity:<source_code>:<target_code>", the short
    side's ``item_code`` and ``site_code`` null, title "Short in one
    ERP, excess in the other", the detail "<short source> is short
    of <short code>, while <excess source> holds excess of <excess
    code>. AIERP does not move stock between ERPs." — with the
    "Up to <N> units could move." sentence before the last one when
    the comparison row's ``suggested_move_units`` is an integer
    above 0 (N with thousands separators) — (each source the side's
    ``source_system``: "Acumatica" for ``acumatica`` and "Odoo" for
    ``odoo``, compared ignoring case, any other non-empty string as
    stored, or "an ERP" when it is null or empty), view "#/across"
    and ``detected_on`` the answer's ``as_of``.  A row whose fields
    are not what the comparison reports contributes nothing — nothing
    here can raise on a hostile row (never a 500).
    """
    if not isinstance(answer, dict):
        return []
    detected_on = as_date(answer.get("as_of"))
    if detected_on is None:
        return []
    answer_rows = answer.get("rows")
    if not isinstance(answer_rows, list):
        return []
    rows: list[ExceptionRow] = []
    for row in answer_rows:
        if not isinstance(row, dict) or row.get("opportunity") is not True:
            continue
        source_code = row.get("source_code")
        target_code = row.get("target_code")
        if not isinstance(source_code, str) or not isinstance(target_code, str):
            continue
        sides = row.get("sides")
        if not isinstance(sides, list):
            continue
        short_side = _cross_erp_side(sides, row.get("short_side"))
        excess_side = _cross_erp_side(sides, row.get("excess_side"))
        if short_side is None or excess_side is None:
            continue
        short_code = short_side.get("item_code")
        excess_code = excess_side.get("item_code")
        if not isinstance(short_code, str) or not isinstance(excess_code, str):
            continue
        move_units = row.get("suggested_move_units")
        move_sentence = (
            f" Up to {move_units:,} units could move."
            if isinstance(move_units, int)
            and not isinstance(move_units, bool)
            and move_units > 0
            else ""
        )
        rows.append(
            ExceptionRow(
                kind="cross_erp_opportunity",
                severity="medium",
                key=f"cross_erp_opportunity:{source_code}:{target_code}",
                item_code=short_code,
                site_code=None,
                title=TITLES["cross_erp_opportunity"],
                detail=(
                    f"{_cross_erp_source_name(short_side.get('source_system'))} "
                    f"is short of {short_code}, while "
                    f"{_cross_erp_source_name(excess_side.get('source_system'))} "
                    f"holds excess of {excess_code}.{move_sentence} AIERP "
                    "does not move stock between ERPs."
                ),
                view="#/across",
                detected_on=detected_on,
            )
        )
    return rows


def _cross_erp_side(sides: list, index: object) -> dict | None:
    """The side at *index*, or None when the index is not an integer
    in range (a bool never is one) or the side is not a mapping."""
    if isinstance(index, bool) or not isinstance(index, int):
        return None
    if not 0 <= index < len(sides):
        return None
    side = sides[index]
    return side if isinstance(side, dict) else None


def _cross_erp_source_name(source_system: object) -> str:
    """The side's source system for the detail: "Acumatica" for
    ``acumatica`` and "Odoo" for ``odoo`` (compared ignoring case),
    any other non-empty string as stored, or "an ERP" when the side
    stores none (or stores a value that is not a non-empty
    string)."""
    if isinstance(source_system, str) and source_system:
        lowered = source_system.lower()
        if lowered == "acumatica":
            return "Acumatica"
        if lowered == "odoo":
            return "Odoo"
        return source_system
    return "an ERP"

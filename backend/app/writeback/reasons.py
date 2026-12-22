"""Fixed public phrases for stored writeback failures.

``failure_reason`` reads the audit ``error`` text a failed write
stored as ``"ClassName: message"`` and answers the one fixed phrase
for the failure it describes, or None when no rule fits.  The
phrase never carries the exception's message or provider internals.
"""

import re

_TRANSPORT_ERRORS = frozenset(
    {
        "CloseError",
        "ConnectError",
        "ConnectTimeout",
        "LocalProtocolError",
        "NetworkError",
        "OSError",
        "PoolTimeout",
        "ProtocolError",
        "ProxyError",
        "ReadError",
        "ReadTimeout",
        "RemoteProtocolError",
        "SSLError",
        "TimeoutException",
        "TransportError",
        "UnsupportedProtocol",
        "WriteError",
        "WriteTimeout",
    }
)

_HTTP_STATUS_RE = re.compile(r"HTTP\s+(\d+)")
_HTTP_STATUS_END_RE = re.compile(r"HTTP\s+(\d+)$")
_FAILED_WITH_RE = re.compile(r"failed with ([A-Za-z_][A-Za-z0-9_]*)$")
_NO_MATCH_RE = re.compile(r"^no\s+\S.*\s(?:matches|for)\b", re.DOTALL)


def failure_reason(stored_error: str | None) -> str | None:
    """The fixed public phrase for a stored writeback error.

    Text quoted behind an HTTP status is cut off first, so the
    provider's own words never decide the phrase; the first rule
    that fits then wins, in the order the rules are checked below.
    """
    if not isinstance(stored_error, str) or not stored_error:
        return None
    text = stored_error
    status_match = _HTTP_STATUS_RE.search(text)
    if status_match is not None:
        text = text[: status_match.end()]
    if ": " in text:
        class_name, message = text.split(": ", 1)
    elif ":" in text:
        class_name, message = text.split(":", 1)
        message = message.lstrip()
    else:
        class_name, message = text, ""
    class_name = class_name.strip()
    if class_name.endswith("WritesDisabledError"):
        return "writes to the ERP are switched off"
    if class_name.endswith("ConfigError"):
        return "the connection to the ERP is not set up"
    failed_with = _FAILED_WITH_RE.search(text)
    if failed_with is not None and failed_with.group(1) in _TRANSPORT_ERRORS:
        return "the ERP did not answer"
    status_end = _HTTP_STATUS_END_RE.search(text)
    if status_end is not None:
        status = int(status_end.group(1))
        if 500 <= status <= 599:
            return "the ERP answered with an error"
    if " malformed" in text or " not valid JSON" in text:
        return "the ERP's answer could not be read"
    if class_name.endswith("AuthError"):
        return "the ERP refused the connection's user"
    if class_name.endswith("WriteVerificationError"):
        return "the ERP kept other values"
    if _NO_MATCH_RE.match(message) is not None:
        return "the ERP has no reorder settings for this item at this site"
    if message.startswith("multiple ") or message.startswith("more than one "):
        return "the ERP has more than one match for this item at this site"
    if status_end is not None or text.endswith("returned a JSON-RPC error"):
        return "the ERP refused the request"
    return None

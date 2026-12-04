"""Issue #1762 proof: the three feed clients share one environment module.

With no database and no network, proves that ``app.feed.erp_env``
carries the copies' rules and messages — ``require_env`` raises the
error class it is given, with the exact message, for an unset and a
blank variable, and returns a set value unchanged; ``ca_bundle_path``
is None for unset and blank and the trimmed value otherwise;
``request_timeout`` returns 90.0 for "90", 12.5 for " 12.5 ", and the
given default for unset, "", "0", "-3", "abc", "inf" and "nan"; and
``ensure_ca_bundle_readable`` accepts None and a readable file, and
raises the given error class, with the exact message naming the
variable, for a missing file — and that each of the AIDW, Acumatica,
and Odoo client modules delegates its four environment helpers to the
shared module, passing its own variable names, its own default
timeout, and its own error class.
"""

import pytest

import app.feed.acumatica_client as acumatica_client
import app.feed.aidw_client as aidw_client
import app.feed.erp_env as erp_env
import app.feed.odoo_client as odoo_client

PROOF_REQ_VAR = "ISSUE1762_PROOF_REQ"
PROOF_BUNDLE_VAR = "ISSUE1762_PROOF_BUNDLE"
PROOF_TIMEOUT_VAR = "ISSUE1762_PROOF_TIMEOUT"

CLIENTS = [
    (
        aidw_client,
        aidw_client.AidwFeedConfigError,
        aidw_client.CA_BUNDLE_VAR,
        aidw_client.FEED_TIMEOUT_VAR,
    ),
    (
        acumatica_client,
        acumatica_client.AcumaticaConfigError,
        acumatica_client.CA_BUNDLE_VAR,
        acumatica_client.TIMEOUT_VAR,
    ),
    (
        odoo_client,
        odoo_client.OdooConfigError,
        odoo_client.CA_BUNDLE_VAR,
        odoo_client.TIMEOUT_VAR,
    ),
]


class _ProofError(Exception):
    """Error class the proof hands the shared helpers."""


class _Recorder:
    """Stand-in for one shared helper: records its arguments.

    Returns a marker so the client helper's own return value can be
    checked against what the shared function returned.
    """

    def __init__(self, marker):
        self.marker = marker
        self.calls = []

    def __call__(self, *args):
        self.calls.append(args)
        return self.marker


def test_issue1762_freeform(monkeypatch, tmp_path):
    # The shared helpers, against variable names only this proof uses.

    monkeypatch.delenv(PROOF_REQ_VAR, raising=False)
    with pytest.raises(_ProofError) as excinfo:
        erp_env.require_env(PROOF_REQ_VAR, _ProofError)
    assert type(excinfo.value) is _ProofError
    assert str(excinfo.value) == f"{PROOF_REQ_VAR} must be set to a non-blank value"
    monkeypatch.setenv(PROOF_REQ_VAR, "   ")
    with pytest.raises(_ProofError) as excinfo:
        erp_env.require_env(PROOF_REQ_VAR, _ProofError)
    assert type(excinfo.value) is _ProofError
    assert str(excinfo.value) == f"{PROOF_REQ_VAR} must be set to a non-blank value"
    monkeypatch.setenv(PROOF_REQ_VAR, "  kept  ")
    assert erp_env.require_env(PROOF_REQ_VAR, _ProofError) == "  kept  "

    monkeypatch.delenv(PROOF_BUNDLE_VAR, raising=False)
    assert erp_env.ca_bundle_path(PROOF_BUNDLE_VAR) is None
    monkeypatch.setenv(PROOF_BUNDLE_VAR, "  ")
    assert erp_env.ca_bundle_path(PROOF_BUNDLE_VAR) is None
    monkeypatch.setenv(PROOF_BUNDLE_VAR, "  /tmp/proof-bundle.pem  ")
    assert erp_env.ca_bundle_path(PROOF_BUNDLE_VAR) == "/tmp/proof-bundle.pem"

    monkeypatch.delenv(PROOF_TIMEOUT_VAR, raising=False)
    assert erp_env.request_timeout(PROOF_TIMEOUT_VAR, 42.0) == 42.0
    for raw, expected in (("90", 90.0), (" 12.5 ", 12.5)):
        monkeypatch.setenv(PROOF_TIMEOUT_VAR, raw)
        assert erp_env.request_timeout(PROOF_TIMEOUT_VAR, 42.0) == expected
    for raw in ("", "0", "-3", "abc", "inf", "nan"):
        monkeypatch.setenv(PROOF_TIMEOUT_VAR, raw)
        assert erp_env.request_timeout(PROOF_TIMEOUT_VAR, 42.0) == 42.0

    assert (
        erp_env.ensure_ca_bundle_readable(None, PROOF_BUNDLE_VAR, _ProofError) is None
    )
    bundle_file = tmp_path / "proof-bundle.pem"
    bundle_file.write_bytes(b"proof certificate")
    assert (
        erp_env.ensure_ca_bundle_readable(
            str(bundle_file), PROOF_BUNDLE_VAR, _ProofError
        )
        is None
    )
    with pytest.raises(_ProofError) as excinfo:
        erp_env.ensure_ca_bundle_readable(
            str(tmp_path / "missing-bundle.pem"), PROOF_BUNDLE_VAR, _ProofError
        )
    assert type(excinfo.value) is _ProofError
    assert str(excinfo.value) == (
        f"{PROOF_BUNDLE_VAR} names a file that does not exist or cannot be read"
    )

    # Each client's four helpers delegate to the shared module with the
    # client's own arguments.

    for module, error_cls, ca_var, timeout_var in CLIENTS:
        require = _Recorder("require-marker")
        bundle = _Recorder("bundle-marker")
        timeout = _Recorder("timeout-marker")
        ensure = _Recorder("ensure-marker")
        monkeypatch.setattr(erp_env, "require_env", require)
        monkeypatch.setattr(erp_env, "ca_bundle_path", bundle)
        monkeypatch.setattr(erp_env, "request_timeout", timeout)
        monkeypatch.setattr(erp_env, "ensure_ca_bundle_readable", ensure)
        assert module._require_env("SOME_VAR") == "require-marker"
        assert require.calls == [("SOME_VAR", error_cls)]
        assert module._ca_bundle_path() == "bundle-marker"
        assert bundle.calls == [(ca_var,)]
        assert module._request_timeout() == "timeout-marker"
        assert timeout.calls == [(timeout_var, module._REQUEST_TIMEOUT)]
        assert module._ensure_ca_bundle_readable("/some/bundle.pem") == "ensure-marker"
        assert ensure.calls == [("/some/bundle.pem", ca_var, error_cls)]

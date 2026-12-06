"""Issue #1804 proof: the feed clients share their environment checks.

The Acumatica, Odoo, and AIDW feed clients each validate their base
URL and build their per-call ``httpx.Client`` through two shared
helpers in ``app.feed.erp_env`` — ``validate_base_url`` and
``build_client`` — passing their own error class, messages, and
variable names. No database, no network.

Proved here:

  * each client's check accepts and refuses as before, with its own
    error class and message: Acumatica keeps an instance path and
    drops the trailing slash (``https://erp.example.com/Tenant/``
    gives ``https://erp.example.com/Tenant``) and refuses a path with
    a space or with an empty segment with the base-URL message; Odoo
    refuses any path, ``/web`` for one; AIDW refuses ``http`` and any
    path; Acumatica and Odoo refuse ``http`` with the insecure-URL
    message while the allow switch is off and accept it while it is
    on; and all three refuse, with the base-URL message, surrounding
    whitespace, ``ftp``, no host, user info, a port of 99999, a
    query, and a fragment;
  * the builder: ``erp_env.build_client(None, 7.5, ...)`` gives a
    client with that timeout and no redirect following, and a file
    that is not a certificate bundle raises the given error class
    with a message naming the variable and the client;
  * the clients use them: with the two shared helpers replaced by
    recorders, each client's ``_validate_base_url`` and
    ``_build_client`` call them with that client's arguments.
"""

import pytest

from app.feed import acumatica_client, aidw_client, erp_env, odoo_client


def test_issue1804_freeform(tmp_path, monkeypatch):
    def refuses(fn, url, error_cls, message, *extra):
        with pytest.raises(error_cls) as excinfo:
            fn(url, *extra)
        assert str(excinfo.value) == message

    # -- each client's check accepts and refuses as before -------------

    # Acumatica keeps an instance path and drops the trailing slash.
    assert (
        acumatica_client._validate_base_url("https://erp.example.com/Tenant/", True)
        == "https://erp.example.com/Tenant"
    )
    assert (
        acumatica_client._validate_base_url("https://erp.example.com", True)
        == "https://erp.example.com"
    )
    for bad_path in (
        "https://erp.example.com/My Tenant/",
        "https://erp.example.com/a//b",
    ):
        refuses(
            acumatica_client._validate_base_url,
            bad_path,
            acumatica_client.AcumaticaConfigError,
            acumatica_client._BASE_URL_ERROR,
            True,
        )

    # Odoo refuses any path.
    assert (
        odoo_client._validate_base_url("https://odo.example.com/", False)
        == "https://odo.example.com"
    )
    refuses(
        odoo_client._validate_base_url,
        "https://odo.example.com/web",
        odoo_client.OdooConfigError,
        odoo_client._BASE_URL_ERROR,
        False,
    )

    # AIDW refuses http and any path.
    assert (
        aidw_client._validate_base_url("https://aidw.example.com/")
        == "https://aidw.example.com"
    )
    for bad in ("http://aidw.example.com", "https://aidw.example.com/api"):
        refuses(
            aidw_client._validate_base_url,
            bad,
            aidw_client.AidwFeedConfigError,
            aidw_client._BASE_URL_ERROR,
        )

    # Acumatica and Odoo refuse http while the switch is off and
    # accept it while it is on.
    refuses(
        acumatica_client._validate_base_url,
        "http://erp.example.com",
        acumatica_client.AcumaticaConfigError,
        acumatica_client._INSECURE_URL_ERROR,
        False,
    )
    assert (
        acumatica_client._validate_base_url("http://erp.example.com", True)
        == "http://erp.example.com"
    )
    refuses(
        odoo_client._validate_base_url,
        "http://odo.example.com",
        odoo_client.OdooConfigError,
        odoo_client._INSECURE_URL_ERROR,
        False,
    )
    assert (
        odoo_client._validate_base_url("http://odo.example.com", True)
        == "http://odo.example.com"
    )

    # All three refuse the malformed shapes with the base-URL message.
    for url in (
        " https://erp.example.com",
        "ftp://erp.example.com",
        "https://",
        "https://user@erp.example.com",
        "https://erp.example.com:99999",
        "https://erp.example.com?x=1",
        "https://erp.example.com#frag",
    ):
        refuses(
            acumatica_client._validate_base_url,
            url,
            acumatica_client.AcumaticaConfigError,
            acumatica_client._BASE_URL_ERROR,
            True,
        )
        refuses(
            odoo_client._validate_base_url,
            url,
            odoo_client.OdooConfigError,
            odoo_client._BASE_URL_ERROR,
            True,
        )
        refuses(
            aidw_client._validate_base_url,
            url,
            aidw_client.AidwFeedConfigError,
            aidw_client._BASE_URL_ERROR,
        )

    # -- the builder -----------------------------------------------------

    client = erp_env.build_client(
        None, 7.5, RuntimeError, "TEST_CA_BUNDLE", "the test client"
    )
    try:
        assert client.timeout.read == 7.5
        assert client.follow_redirects is False
    finally:
        client.close()

    class BundleError(Exception):
        pass

    bad_bundle = tmp_path / "not-a-bundle.pem"
    bad_bundle.write_bytes(b"this is not a certificate bundle")
    with pytest.raises(BundleError) as excinfo:
        erp_env.build_client(
            str(bad_bundle), 7.5, BundleError, "TEST_CA_BUNDLE", "the test client"
        )
    message = str(excinfo.value)
    assert message.startswith(
        "TEST_CA_BUNDLE could not be applied to the test client ("
    )

    # -- the clients use the shared helpers ------------------------------

    recorded: list[tuple] = []

    def record_validate(base_url, error, message, **kwargs):
        recorded.append((base_url, error, message, kwargs))
        return "https://recorded.example.com"

    monkeypatch.setattr(erp_env, "validate_base_url", record_validate)

    assert (
        acumatica_client._validate_base_url("https://erp.example.com/T/", True)
        == "https://recorded.example.com"
    )
    assert recorded == [
        (
            "https://erp.example.com/T/",
            acumatica_client.AcumaticaConfigError,
            acumatica_client._BASE_URL_ERROR,
            {
                "insecure_message": acumatica_client._INSECURE_URL_ERROR,
                "allow_insecure": True,
                "path": acumatica_client._INSTANCE_PATH_RE,
            },
        )
    ]
    recorded.clear()

    assert (
        odoo_client._validate_base_url("https://odo.example.com/", False)
        == "https://recorded.example.com"
    )
    assert recorded == [
        (
            "https://odo.example.com/",
            odoo_client.OdooConfigError,
            odoo_client._BASE_URL_ERROR,
            {
                "insecure_message": odoo_client._INSECURE_URL_ERROR,
                "allow_insecure": False,
            },
        )
    ]
    recorded.clear()

    assert (
        aidw_client._validate_base_url("https://aidw.example.com")
        == "https://recorded.example.com"
    )
    assert recorded == [
        (
            "https://aidw.example.com",
            aidw_client.AidwFeedConfigError,
            aidw_client._BASE_URL_ERROR,
            {},
        )
    ]

    recorded = []

    def record_build(ca_bundle, timeout, error, var, name):
        recorded.append((ca_bundle, timeout, error, var, name))
        return "a client"

    monkeypatch.setattr(erp_env, "build_client", record_build)

    assert acumatica_client._build_client("/ca/bundle.pem", 12.5) == "a client"
    assert recorded == [
        (
            "/ca/bundle.pem",
            12.5,
            acumatica_client.AcumaticaConfigError,
            acumatica_client.CA_BUNDLE_VAR,
            "the Acumatica client",
        )
    ]
    recorded.clear()

    assert odoo_client._build_client(None, 7.5) == "a client"
    assert recorded == [
        (
            None,
            7.5,
            odoo_client.OdooConfigError,
            odoo_client.CA_BUNDLE_VAR,
            "the Odoo client",
        )
    ]
    recorded.clear()

    assert aidw_client._build_client(None, 7.5) == "a client"
    assert recorded == [
        (
            None,
            7.5,
            aidw_client.AidwFeedConfigError,
            aidw_client.CA_BUNDLE_VAR,
            "the feed client",
        )
    ]

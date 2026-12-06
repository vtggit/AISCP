"""Issue #1850 proof: base-URL path rules with no ``path`` argument.

No database and no network are involved.

* Odoo's ``_validate_base_url`` refuses ``https://odo.example.com//``
  and ``https://odo.example.com///`` with ``OdooConfigError`` carrying
  ``_BASE_URL_ERROR``, and still accepts ``https://odo.example.com/`` —
  giving ``https://odo.example.com`` — and ``https://odo.example.com``;
* AIDW's ``_validate_base_url`` refuses ``https://aidw.example.com//``
  with ``AidwFeedConfigError`` carrying ``_BASE_URL_ERROR``, and still
  accepts ``https://aidw.example.com/``;
* ``erp_env.validate_base_url`` called without ``path`` raises the given
  error with the given message on ``https://h.example.com//``;
* ``erp_env.validate_base_url`` called with a ``path`` is unchanged: it
  drops only the path's first slash and its trailing slashes before the
  match, so ``https://h.example.com//Tenant//`` still raises the given
  error, and ``https://h.example.com/Tenant//`` gives
  ``https://h.example.com/Tenant``;
* Acumatica's ``_validate_base_url``, which passes ``path``, still
  accepts ``https://erp.example.com//`` and
  ``https://erp.example.com/Tenant//``, giving ``https://erp.example.com``
  and ``https://erp.example.com/Tenant``.
"""

import re

import pytest

from app.feed import acumatica_client, aidw_client, erp_env, odoo_client
from app.feed.aidw_client import AidwFeedConfigError
from app.feed.odoo_client import OdooConfigError


def test_issue1850_freeform() -> None:
    for url in ("https://odo.example.com//", "https://odo.example.com///"):
        with pytest.raises(OdooConfigError) as excinfo:
            odoo_client._validate_base_url(url, False)
        assert str(excinfo.value) == odoo_client._BASE_URL_ERROR
    assert (
        odoo_client._validate_base_url("https://odo.example.com/", False)
        == "https://odo.example.com"
    )
    assert (
        odoo_client._validate_base_url("https://odo.example.com", False)
        == "https://odo.example.com"
    )

    with pytest.raises(AidwFeedConfigError) as excinfo:
        aidw_client._validate_base_url("https://aidw.example.com//")
    assert str(excinfo.value) == aidw_client._BASE_URL_ERROR
    assert (
        aidw_client._validate_base_url("https://aidw.example.com/")
        == "https://aidw.example.com"
    )

    with pytest.raises(ValueError) as excinfo:
        erp_env.validate_base_url("https://h.example.com//", ValueError, "bad")
    assert str(excinfo.value) == "bad"

    with pytest.raises(ValueError) as excinfo:
        erp_env.validate_base_url(
            "https://h.example.com//Tenant//",
            ValueError,
            "bad",
            path=re.compile(r"Tenant"),
        )
    assert str(excinfo.value) == "bad"
    assert (
        erp_env.validate_base_url(
            "https://h.example.com/Tenant//",
            ValueError,
            "bad",
            path=re.compile(r"Tenant"),
        )
        == "https://h.example.com/Tenant"
    )

    assert (
        acumatica_client._validate_base_url("https://erp.example.com//", False)
        == "https://erp.example.com"
    )
    assert (
        acumatica_client._validate_base_url("https://erp.example.com/Tenant//", False)
        == "https://erp.example.com/Tenant"
    )

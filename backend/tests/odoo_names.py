"""Field names as Odoo 20 answers them for a ``fields_get`` question.

The stand-in Odoo servers in the older proofs answer a ``fields_get``
request through :func:`fields_get_result` before they record any
request, so the reads and writes those proofs pin stay unchanged.
Only the models those proofs ask about are named: ``stock.move``
and ``purchase.order.line`` carry their unit in ``uom_id``,
``sale.order.line`` in ``product_uom_id``, and ``uom.uom`` carries
its factor in ``factor``. A supplier price on
``product.supplierinfo`` carries its unit in ``product_uom_id``.
Any other model answers no fields.
"""

_FIELDS: dict[str, dict[str, str]] = {
    "stock.move": {"uom_id": "many2one"},
    "purchase.order.line": {"uom_id": "many2one", "date_promised": "datetime"},
    "sale.order.line": {"product_uom_id": "many2one"},
    "product.supplierinfo": {"product_uom_id": "many2one"},
    "uom.uom": {"factor": "float"},
}


def fields_get_result(model: str) -> dict[str, dict[str, str]]:
    """Return a fresh ``fields_get`` answer for ``model`` as Odoo 20 does."""
    return {name: {"type": kind} for name, kind in _FIELDS.get(model, {}).items()}

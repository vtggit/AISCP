"""Issue #1720 proof: the similar candidates read one prefix-grouped
scan of the terms rows.

The answer: ``second_sources`` is called with the module's own names
monkeypatched — the three repository classes become stand-ins whose
``list`` or ``list_all`` returns the test's rows, ``supplier_risk``
and ``recommendations_for_all`` become lambdas returning the test's
risk answer and ``[]``, and ``_stored_second_source_settings``
becomes a lambda returning ``{}`` — and the prefix length is read
with ``_similar_prefix_length({})``.  The data: 400 seeded-random
terms rows over 12 suppliers, item codes drawn from a few shared
prefixes such as ``AB0`` plus three digits, and four risk entries
with the risks low, medium, high and null, naming 40 sole-source
items, a code shorter than the prefix and a code no terms row
holds.  For every entry, its candidates with ``basis`` ``similar``
equal, field for field and in order, a brute-force reference
written here that scans every terms row whose item code is a string,
differs from the entry's item and starts with its prefix, counts the
distinct item codes per supplier, drops the entry's own supplier and
its terms candidates, ranks risk low, medium, high, then null, then
``similar_items`` descending, then ``supplier_code`` and keeps
three.  At least 10 entries have a similar candidate.

The cost: with the same monkeypatching, 3,000 terms rows whose item
codes are instances of ``_CountingCode`` — a ``str`` subclass that
counts each call to its ``startswith`` and ``__eq__`` and keeps
``__hash__ = str.__hash__`` — drawn from 12,000 possible values, and
300 sole-source items, one ``second_sources()`` call makes at most
30,000 such calls in total.
"""

import random

import app.recommend.second_source as second_source

AS_OF = "2026-12-01"

# A few shared prefixes, each with three digits: 4,000 possible
# item codes, ~100 terms rows per prefix.
PREFIXES = ("AB0", "CD1", "EF2", "GH3")

# The 12 prefixes of the cost rows' codes: 12 x 1,000 = 12,000
# possible values.
COST_PREFIXES = tuple(f"AB{i}" for i in range(12))

# The 12 suppliers of the terms rows.
SUPPLIERS = tuple(f"SUP-{i:02d}" for i in range(1, 13))

RISKS = ("low", "medium", "high", None)


class _CountingCode(str):
    """A ``str`` whose ``startswith`` and ``__eq__`` calls are
    counted; ``__hash__`` stays ``str``'s so the codes group and
    deduplicate the way plain codes do."""

    __hash__ = str.__hash__
    startswith_calls = 0
    eq_calls = 0

    def startswith(self, prefix, *args):
        type(self).startswith_calls += 1
        return super().startswith(prefix, *args)

    def __eq__(self, other):
        type(self).eq_calls += 1
        return super().__eq__(other)

    @classmethod
    def reset(cls) -> None:
        cls.startswith_calls = 0
        cls.eq_calls = 0

    @classmethod
    def total(cls) -> int:
        return cls.startswith_calls + cls.eq_calls


def _repository(method_name, rows):
    """A stand-in repository class: ``method_name`` returns the
    test's rows."""

    def answer(self):
        return rows

    return type(f"_{method_name}Repository", (), {method_name: answer})


def _risk_entry(supplier_code, name, risk, item_codes):
    """One fixed rating entry, in the shape ``supplier_risk``
    answers."""
    return {
        "supplier_code": supplier_code,
        "supplier_name": name,
        "risk": risk,
        "late": False,
        "variable": False,
        "sole_source_item_codes": list(item_codes),
    }


def _terms_row(rng, code, supplier_code):
    """One seeded-random terms row for the code and supplier."""
    return {
        "item_code": code,
        "supplier_code": supplier_code,
        "is_default": rng.random() < 0.5,
        "lead_time_days": rng.choice([None, 0, 5, 10, 20, 30]),
        "min_order_qty": rng.choice([None, 1, 10, 100]),
        "source_system": rng.choice(["ERP-1", "ERP-2"]),
    }


def _risk_rank(risk):
    """The reference's candidate risk rank: low, medium, high, then
    null (and a level the rating never answers)."""
    if risk is None:
        return 3
    return {"low": 0, "medium": 1, "high": 2}.get(risk, 3)


def test_issue1720_freeform(monkeypatch):
    rng = random.Random(1720)
    prefix_length = second_source._similar_prefix_length({})

    # The 400 terms rows: seeded-random codes over a few shared
    # prefixes, over the 12 suppliers.
    terms_rows = [
        _terms_row(
            rng,
            rng.choice(PREFIXES) + f"{rng.randrange(1000):03d}",
            rng.choice(SUPPLIERS),
        )
        for _ in range(400)
    ]
    present = {row["item_code"] for row in terms_rows}
    # A code no terms row holds: a full-length code outside the rows.
    absent_code = next(
        prefix + f"{i:03d}"
        for prefix in PREFIXES
        for i in range(1000)
        if prefix + f"{i:03d}" not in present
    )
    # A code shorter than the prefix.
    short_code = PREFIXES[0][: prefix_length - 1]

    suppliers = [
        {"supplier_code": code, "name": f"Supplier {i + 1}"}
        for i, code in enumerate(SUPPLIERS)
    ]

    # Four risk entries, risks low, medium, high and null, naming the
    # 40 sole-source items (all held by at least one terms row) plus
    # the short code and the code no terms row holds.
    drawn = rng.sample(sorted(present), 40)
    named = [drawn[i * 10 : (i + 1) * 10] for i in range(4)]
    named[0].append(short_code)
    named[1].append(absent_code)
    risk_answer = {
        "as_of": AS_OF,
        "suppliers": [
            _risk_entry(SUPPLIERS[i], f"Supplier {i + 1}", risk, named[i])
            for i, risk in enumerate(RISKS)
        ],
    }
    risk_by_code = {entry["supplier_code"]: entry for entry in risk_answer["suppliers"]}
    supplier_name_by_code = {
        supplier["supplier_code"]: supplier["name"] for supplier in suppliers
    }

    monkeypatch.setattr(
        second_source,
        "SupplierTermsPostgresRepository",
        _repository("list", terms_rows),
    )
    monkeypatch.setattr(
        second_source,
        "InventoryItemPostgresRepository",
        _repository("list_all", []),
    )
    monkeypatch.setattr(
        second_source, "SupplierPostgresRepository", _repository("list_all", suppliers)
    )
    monkeypatch.setattr(second_source, "supplier_risk", lambda: risk_answer)
    monkeypatch.setattr(second_source, "recommendations_for_all", lambda: [])
    monkeypatch.setattr(second_source, "_stored_second_source_settings", lambda: {})

    def _terms_supplier_codes(item_code, own_code):
        """The entry's terms-candidate supplier codes, from the rows:
        the suppliers with a terms row for the item, the entry's own
        supplier never among them."""
        codes = set()
        for row in terms_rows:
            supplier_code = row.get("supplier_code")
            if supplier_code is None or supplier_code == own_code:
                continue
            if row.get("item_code") == item_code:
                codes.add(supplier_code)
        return codes

    def _reference_similar(item_code, own_code, terms_codes):
        """The brute-force similar candidates: every terms row whose
        item code is a string, differs from the entry's item and
        starts with its prefix, the distinct codes per supplier, the
        entry's own supplier and its terms candidates dropped, ranked
        and kept to three."""
        if prefix_length <= 0 or len(item_code) < prefix_length:
            return []
        prefix = item_code[:prefix_length]
        codes_by_supplier: dict = {}
        for row in terms_rows:
            other_code = row.get("item_code")
            if not isinstance(other_code, str):
                continue
            supplier_code = row.get("supplier_code")
            if supplier_code is None:
                continue
            if other_code == item_code or not other_code.startswith(prefix):
                continue
            codes_by_supplier.setdefault(supplier_code, set()).add(other_code)
        similar = []
        for supplier_code, codes in codes_by_supplier.items():
            if supplier_code == own_code or supplier_code in terms_codes:
                continue
            risk_entry = risk_by_code.get(supplier_code)
            risk = risk_entry.get("risk") if isinstance(risk_entry, dict) else None
            name = supplier_name_by_code.get(supplier_code)
            if name is None and isinstance(risk_entry, dict):
                name = risk_entry.get("supplier_name")
            similar.append(
                {
                    "supplier_code": supplier_code,
                    "supplier_name": name,
                    "source_system": None,
                    "lead_time_days": None,
                    "min_order_qty": None,
                    "risk": risk,
                    "basis": "similar",
                    "similar_items": len(codes),
                }
            )
        similar.sort(
            key=lambda candidate: (
                _risk_rank(candidate["risk"]),
                -candidate["similar_items"],
                candidate["supplier_code"],
            )
        )
        return similar[:3]

    answer = second_source.second_sources()
    with_similar = 0
    for entry in answer["items"]:
        item_code = entry["item_code"]
        own_code = entry["supplier_code"]
        expected = _reference_similar(
            item_code, own_code, _terms_supplier_codes(item_code, own_code)
        )
        actual = [c for c in entry["candidates"] if c["basis"] == "similar"]
        assert actual == expected, (own_code, item_code)
        if actual:
            with_similar += 1
    assert with_similar >= 10

    # The cost: the same monkeypatching, 3,000 terms rows whose codes
    # count their startswith and __eq__ calls, drawn from 12,000
    # possible values, and 300 sole-source items.
    cost_rng = random.Random(1720)
    cost_rows = [
        _terms_row(
            cost_rng,
            _CountingCode(
                cost_rng.choice(COST_PREFIXES) + f"{cost_rng.randrange(1000):03d}"
            ),
            cost_rng.choice(SUPPLIERS),
        )
        for _ in range(3000)
    ]
    cost_pool = [prefix + f"{i:03d}" for prefix in COST_PREFIXES for i in range(1000)]
    cost_items = [_CountingCode(code) for code in cost_rng.sample(cost_pool, 300)]
    cost_risk_answer = {
        "as_of": AS_OF,
        "suppliers": [
            _risk_entry(
                SUPPLIERS[i],
                f"Supplier {i + 1}",
                risk,
                cost_items[i * 75 : (i + 1) * 75],
            )
            for i, risk in enumerate(RISKS)
        ],
    }
    monkeypatch.setattr(
        second_source,
        "SupplierTermsPostgresRepository",
        _repository("list", cost_rows),
    )
    monkeypatch.setattr(second_source, "supplier_risk", lambda: cost_risk_answer)

    _CountingCode.reset()
    second_source.second_sources()
    total = _CountingCode.total()
    # The counting codes were exercised, and the one prefix-grouped
    # scan stays far below a per-entry rescan of the read.
    assert 0 < total <= 30_000

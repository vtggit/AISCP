"""Issue #1675 proof: scalars are taken without a copy_tree call.

A tree holding every scalar type, a list of dicts, a tuple with a
list in it, a set, a frozenset, an int subclass value and a dict
subclass value comes back equal, every container in it a new
object, the scalars — the int subclass value included — the same
objects, and the dict subclass value a new object of the same class
with its own list.  And with copy_tree replaced by a wrapper that
counts its calls, so the recursive calls go through it too, copying
a list of 1000 dicts of 10 int values each makes at most 1001
calls.
"""

import datetime
import decimal

import app.db.read_cache as read_cache
from app.db.read_cache import copy_tree


class _Int(int):
    """An int subclass: its exact type is not in _SCALAR_TYPES."""


class _Dict(dict):
    """A dict subclass: its type is not exactly dict, so copy_tree
    copies it with copy.deepcopy."""


def _containers(value, found):
    """Append every dict, list, tuple and set of a tree, in
    traversal order, to found."""
    if isinstance(value, dict):
        found.append(value)
        for item in value.values():
            _containers(item, found)
    elif isinstance(value, (list, tuple, set, frozenset)):
        found.append(value)
        for item in value:
            _containers(item, found)


def test_issue1675_freeform(monkeypatch) -> None:
    tree = {
        "none": None,
        "bool": True,
        "int": 7,
        "float": 1.5,
        "str": "text",
        "bytes": b"bytes",
        "decimal": decimal.Decimal("19.99"),
        "date": datetime.date(2026, 12, 1),
        "datetime": datetime.datetime(2026, 12, 1, 8, 30, 0),
        "time": datetime.time(8, 30, 0),
        "timedelta": datetime.timedelta(days=2, hours=3),
        "list_of_dicts": [{"a": 1}, {"b": 2}],
        "tuple_with_list": (3, [4, 5]),
        "set": {1, 2, 3},
        "frozenset": frozenset({4, 5, 6}),
        "int_subclass": _Int(42),
        "dict_subclass": _Dict(x=[10, 11]),
    }

    copied = copy_tree(tree)

    # The copy equals the tree...
    assert copied == tree
    # ...and every dict, list, tuple and set in it is a new object.
    originals = []
    _containers(tree, originals)
    copies = []
    _containers(copied, copies)
    assert len(copies) == len(originals)
    assert all(original is not new for original, new in zip(originals, copies))
    # The scalars, and the int subclass value, are the same objects.
    for key in (
        "none",
        "bool",
        "int",
        "float",
        "str",
        "bytes",
        "decimal",
        "date",
        "datetime",
        "time",
        "timedelta",
        "int_subclass",
    ):
        assert copied[key] is tree[key]
    # The dict subclass value is a new object of the same class,
    # with its own list.
    assert copied["dict_subclass"] is not tree["dict_subclass"]
    assert type(copied["dict_subclass"]) is _Dict
    assert copied["dict_subclass"]["x"] is not tree["dict_subclass"]["x"]
    assert copied["dict_subclass"]["x"] == [10, 11]

    # Scalars are taken without a call of copy_tree: through a
    # wrapper that counts its calls, the recursive calls included,
    # a list of 1000 dicts of 10 int values each copies in at most
    # 1001 calls, the list and its 1000 dicts.
    calls = 0
    real_copy_tree = read_cache.copy_tree

    def counting(value):
        nonlocal calls
        calls += 1
        return real_copy_tree(value)

    monkeypatch.setattr(read_cache, "copy_tree", counting)
    big = [{f"v{i}": i for i in range(10)} for _ in range(1000)]
    copied_big = read_cache.copy_tree(big)
    assert copied_big == big
    assert calls <= 1001

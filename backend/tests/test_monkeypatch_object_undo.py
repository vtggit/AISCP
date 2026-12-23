"""A method replaced on a shared object comes back through its class.

The modules keep shared repository objects (``stockout._on_hand_repo``), and tests replace
their reads either on the object or on its class. pytest's own undo of a replacement on the
object leaves the old bound method on the object, where it hides every later replacement on
the class. #2172's first build stopped on that: after its proof, three earlier proofs read
the real tables instead of their stand-ins. The suite's ``monkeypatch`` (``conftest.py``)
takes that leftover back. Each test below starts a patcher of the suite's own kind, so it can
check the state after an undo inside one test.
"""

from app.recommend import stockout


class _Repository:
    def list_rows(self):
        return "real"


def test_a_method_replaced_on_an_object_comes_back_through_its_class(monkeypatch):
    shared = _Repository()
    patcher = type(monkeypatch)()

    patcher.setattr(shared, "list_rows", lambda: "first test")
    assert shared.list_rows() == "first test"
    patcher.undo()
    assert "list_rows" not in vars(shared), "the undo left the old method on the object"
    assert shared.list_rows() == "real"

    patcher.setattr(_Repository, "list_rows", lambda self: "second test")
    assert (
        shared.list_rows() == "second test"
    ), "the object hides the class's replacement"
    patcher.undo()
    assert shared.list_rows() == "real"


def test_an_attribute_the_object_held_is_put_back(monkeypatch):
    shared = _Repository()

    def own():
        return "own"

    shared.list_rows = own
    patcher = type(monkeypatch)()
    patcher.setattr(shared, "list_rows", lambda: "patched")
    patcher.undo()
    assert vars(shared)["list_rows"] is own
    assert shared.list_rows() == "own"


def test_a_module_s_shared_repository(monkeypatch):
    repo = stockout._on_hand_repo
    patcher = type(monkeypatch)()

    patcher.setattr(repo, "list_rows", lambda limit, offset: ["first test"])
    patcher.undo()
    assert "list_rows" not in vars(
        repo
    ), "the undo left the old method on the shared object"

    patcher.setattr(
        type(repo), "list_rows", lambda self, limit, offset: ["second test"]
    )
    assert repo.list_rows(10, 0) == [
        "second test"
    ], "the shared object hides the class's replacement"
    patcher.undo()
    assert "list_rows" not in vars(repo)

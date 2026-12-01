"""The (item_code, site_code) pair-set predicate for the pair-scoped readers.

The pair-scoped readers (the demand statistics, the counted overrides,
the counted signals and the two open-lines repositories) each filter a
table to a set of (item_code, site_code) pairs.  The set is bound as
two text arrays — the item codes and the site codes, in the pairs'
order — which ``unnest`` zips into the pair rows the predicate tests
against, so a pair set of any size stays two bind parameters.
"""

from __future__ import annotations

from collections.abc import Sequence


def pair_in(item_column: str, site_column: str) -> str:
    """The pair-set predicate over two columns, with two ``%s`` binds.

    The binds are the two arrays ``pair_params`` returns; ``unnest``
    zips them into the (item, site) rows the predicate tests against,
    so one pair row is tested per element of the arrays.
    """
    return (
        f"({item_column}, {site_column}) "
        "IN (SELECT * FROM unnest(%s::text[], %s::text[]))"
    )


def pair_params(
    pairs: Sequence[tuple[str, str]],
) -> tuple[list[str], list[str]]:
    """The two binds of ``pair_in`` for a pair set, in the pairs' order.

    The item codes of the pairs and the site codes of the pairs, each
    as one list of texts; ``list(pair_params(pairs))`` is the flat
    parameter sequence the two binds take.
    """
    return (
        [item_code for item_code, _site_code in pairs],
        [site_code for _item_code, site_code in pairs],
    )

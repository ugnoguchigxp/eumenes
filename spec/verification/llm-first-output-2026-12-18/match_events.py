"""Match singleton CLI histogram observations to completed requests. No external I/O."""
from collections import Counter

KINDS = {
    "codex.rate_limits": "limits",
    "response.created": "created",
    "response.output_item.added": "added",
}


def match(requests, windows, tolerance=12):
    """Indices local to one trial. Timestamps and durations in ms.

    Reconstruct arrival times using the three poll durations. Only accept a
    chain whose endpoint matches the independent per-request CLI time and
    whose members all fall inside their own export intervals. A bucket that
    aggregates two events, or an item that fits two requests, is not split.
    """
    def fits(window, when):
        return window["begin"] - tolerance <= when <= window["end"] + tolerance

    by_kind = {kind: [] for kind in KINDS.values()}
    for key, w in enumerate(windows):
        if w["count"] == 1:
            by_kind[w["kind"]].append((key, w))
    outputs = {q["index"]: q["start"] + q["itemMs"] for q in requests if q["itemMs"] is not None}
    candidates = {}
    uses = Counter()
    for key, item_at in outputs.items():
        start = requests[key]["start"]
        chains = []
        for i, added in by_kind["added"]:
            if not fits(added, item_at):
                continue
            if sum(fits(added, other) for other in outputs.values()) != 1:
                continue
            for j, created in by_kind["created"]:
                if not fits(created, item_at - added["wait"]):
                    continue
                for k, limits in by_kind["limits"]:
                    t1 = start + limits["wait"]
                    t2 = t1 + created["wait"]
                    rest = item_at - t2 - added["wait"]
                    if (abs(rest) <= tolerance and fits(limits, t1) and fits(created, t2)
                            and limits["end"] <= created["end"] <= added["end"]):
                        chains.append((k, j, i, rest))
        if chains:
            candidates[key] = chains
            uses.update({bucket for chain in chains for bucket in chain[:3]})
    result = {}
    for key, chains in candidates.items():
        if len(chains) != 1:
            continue
        a, b, c, rest = chains[0]
        if all(uses[x] == 1 for x in (a, b, c)):
            result[key] = (windows[a]["wait"], windows[b]["wait"], windows[c]["wait"], rest)
    return result


if __name__ == "__main__":
    requests = [dict(index=0, start=100, itemMs=411), dict(index=1, start=120, itemMs=None)]
    rows = [dict(kind=kind, begin=t-20, end=t+10, wait=wait, count=1)
            for kind, t, wait in [("limits", 170, 70), ("created", 290, 120), ("added", 510, 220)]]
    assert match(requests, rows) == {0: (70, 120, 220, 1)}
    assert not match(requests, rows[:-1])
    assert not match(requests, rows + rows[1:2])
    assert not match(requests, rows[:-1] + [dict(rows[-1], count=2)])
    assert not match(requests + [dict(index=2, start=99, itemMs=410)], rows)
    assert not match([dict(requests[0], itemMs=455)], rows)
    assert not match(requests, [dict(rows[0], begin=195, end=225)] + rows[1:])
    print("7 event matching checks passed")

"""Offline paired comparison. Input is anonymous counters, never API credentials."""
import csv
from collections import Counter, defaultdict
from math import ceil
from pathlib import Path
from random import Random
from statistics import median

HERE = Path(__file__).resolve().parent


def load(file):
    with (HERE / file).open(encoding="utf8", newline="") as f:
        for row in csv.DictReader(f):
            yield {k: v if k in ("version", "size", "step", "route", "mode")
                   else float(v) if v else None for k, v in row.items()}


def parse():
    sessions = list(load("sessions.csv"))
    grouped = defaultdict(list)
    for attempt in load("attempts.csv"):
        assert attempt["input"] > 0 and 0 <= attempt["read"] <= attempt["input"]
        grouped[attempt["pair"], attempt["turn"], attempt["version"]].append(attempt)
    keys = {(pair, v) for pair in range(1, 9) for v in "BW"}
    assert len(sessions) == len(keys) and {(s["pair"], s["version"]) for s in sessions} == keys
    assert set(grouped) == {(p, t, v) for (p, v) in keys for t in range(1, 6)}
    for s in sessions:
        rows = [r for t in range(1, 6) for r in grouped[s["pair"], t, s["version"]]]
        assert len(rows) == s["foregroundSse"] == 10
        assert sum(r["input"] for r in rows) == s["foregroundInput"]
        assert all(r[k] == s[k] for r in rows for k in ("gap", "size", "order"))
    pairs = []
    for p in range(1, 9):
        for turn in range(1, 6):
            b, w = [grouped[p, turn, v] for v in "BW"]
            for group in (b, w):
                assert [r["step"] for r in group] == ["intake", "reply"]
                i, r = group
                assert i["bodyMs"] == r["bodyMs"] and i["decisionMs"] <= r["sendMs"] + 1
            assert b[0]["order"] != w[0]["order"]
            assert all(b[0][k] == w[0][k] for k in ("size", "gap", "bytes"))
            pairs.append((b, w))
    return sessions, pairs


def p90(values):
    return sorted(values)[ceil(0.9 * len(values)) - 1]


def rate(calls):
    return 100 * sum(a["read"] for a in calls) / sum(a["input"] for a in calls)


def measures(groups):
    times = [i["bodyMs"] for i, _ in groups]
    return median(times), p90(times), rate([a for group in groups for a in group])


def intervals(pairs):
    # Each draw keeps the two versions and all selected turns of a conversation together.
    by_pair = defaultdict(list)
    for pair in pairs:
        by_pair[pair[0][0]["pair"]].append(pair)
    rng = Random(20261218)
    differences = []
    for _ in range(10000):
        sample = [pair for p in rng.choices(sorted(by_pair), k=len(by_pair)) for pair in by_pair[p]]
        b, w = [measures(groups) for groups in zip(*sample)]
        differences.append([y - x for x, y in zip(b, w)])
    return [(round(sorted(col)[249], 2), round(sorted(col)[9749], 2)) for col in zip(*differences)]


def describe(label, pairs, ci=False):
    print(label, "paired turns", len(pairs), "W faster", sum(w[0]["bodyMs"] < b[0]["bodyMs"] for b, w in pairs),
          "same generation input counts", sum(all(x["input"] == y["input"] for x, y in zip(b, w)) for b, w in pairs))
    for groups in zip(*pairs):
        calls = [a for g in groups for a in g]
        missed = sum(a["read"] == 0 for a in calls)
        read, gen, warm = (sum(a[k] or 0 for a in calls) for k in ("read", "input", "warmInput"))
        print(groups[0][0]["version"], "median/p90/read%", *[round(v, 3) for v in measures(groups)],
              "zero calls/turns", missed, sum(any(a["read"] == 0 for a in g) for g in groups),
              "correct/<=2s", sum(i["route"] == "talk" and i["passed"] for i, _ in groups),
              sum(i["bodyMs"] <= 2000 for i, _ in groups), "input/read/warm", int(gen), int(read), int(warm),
              "median unread", median(sum(a["input"] - a["read"] for a in g) for g in groups))
        for steps in zip(*groups):
            print(" ", steps[0]["step"], "read%", round(rate(steps), 3),
                  "counts", dict(Counter(int(a["read"]) for a in steps)))
    if ci:
        print("95% W-B median/p90/read", intervals(pairs))


def timing(groups):
    def dist(label, data):
        print(" ", label, "median/p90", round(median(data), 2), round(p90(data), 2))

    print("timing", groups[0][0]["version"], "ms")
    for steps in zip(*groups):
        print(steps[0]["step"], "requests", len(steps))
        for k in ("mode", "sameSlot", "sameHeader", "prepared", "reused", "continued", "warmInput", "warmRead"):
            print(" ", k, dict(Counter(r[k] for r in steps)))
        ready = [r for r in steps if r["warmDoneMs"] is not None and r["warmDoneMs"] <= 0]
        print("  ready by SDK send / read zero", len(ready), sum(a["read"] == 0 for a in ready))
        for k in ("warmTotalMs", "warmServerMs", "sessionToUserMs", "toRequestMs", "itemMs", "textMs",
                  "preInferenceMs", "serverMs", "completedMs", "output", "reasoning"):
            dist(k, [r[k] for r in steps if r[k] is not None])
        dist("completion minus server", [r["completedMs"] - r["serverMs"] for r in steps])
    d = [i["textMs"] + r["textMs"] for i, r in groups]
    t = [i["bodyMs"] for i, _ in groups]
    dist("decision", [i["decisionMs"] for i, _ in groups])
    dist("both request-to-text waits", d)
    dist("other elapsed time", [x - y for x, y in zip(t, d)])
    print("  earliest response", min(t), "share%", round(100 * sum(d) / sum(t), 2),
          "within 2s decision/waits/response", sum(i["decisionMs"] <= 2000 for i, _ in groups),
          sum(x <= 2000 for x in d), sum(x <= 2000 for x in t))
    high = [i["bodyMs"] for i, r in groups if rate([i, r]) >= 85]
    if high:
        dist("turns with read >=85%, n=" + str(len(high)), high)


def probes():
    print("Additional diagnostic sessions, excluded from the paired comparison")
    attempts = list(load("probe-attempts.csv"))
    sessions = list(load("probe-sessions.csv"))
    assert len(sessions) == 3 and len(attempts) == 30
    with (HERE / "events.csv").open(encoding="utf8", newline="") as f:
        event_rows = list(csv.DictReader(f))
    assert [e["version"] for e in event_rows] == list("BWH")
    for n, event in enumerate(event_rows, 1):
        s = sessions[n - 1]
        v = event["version"]
        steps = [a for a in attempts if a["version"] == v]
        assert s["version"] == v and all(a["order"] == n for a in steps)
        assert all(a["passed"] and a["route"] == "talk" for a in steps)
        assert s["foregroundInput"] == sum(a["input"] for a in steps)
        total, gen = int(event["requests"]), int(event["generations"])
        assert gen == s["foregroundSse"] + s["otherCompleted"]
        assert total == gen + int(event["warmups"])
        assert int(event["afterWarm"]) == sum(a["warmDoneMs"] is not None for a in steps)
        print(v, event["afterWarm"], event["reason"], "mean ms",
              {k: round(int(event[k]) / denom, 2) for k, denom in [
                  ("pollRateInfoMs", total), ("pollCreatedMs", total),
                  ("pollItemMs", gen), ("itemSumMs", gen)]})


def main():
    sessions, pairs = parse()
    for v in "BW":
        group = [s for s in sessions if s["version"] == v]
        print(v, "whole sessions", {k: int(sum(s[k] for s in group)) for k in group[0]
                                    if k.startswith(("foreground", "other", "open"))})
    for first, last in ((1, 1), (2, 2), (3, 5), (2, 5)):
        selected = [p for p in pairs if first <= p[0][0]["turn"] <= last]
        describe(f"turns {first}-{last}", selected, first > 1)
    selected = [p for p in pairs if p[0][0]["turn"] > 1]
    for k, values in (("size", ("short", "long")), ("gap", (0, 3000)), ("order", (1, 2))):
        for v in values:
            describe(f"B {k}={v}", [p for p in selected if p[0][0][k] == v])
    for groups in zip(*selected):
        timing(groups)
    probes()


if __name__ == "__main__":
    main()

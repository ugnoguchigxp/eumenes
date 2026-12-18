"""Recompute the paired history-placement experiment from anonymous counters only."""

import csv
from collections import Counter, defaultdict
from math import ceil
from pathlib import Path
from random import Random
from statistics import median

HERE = Path(__file__).resolve().parent
STRINGS = {"trial", "version", "size", "firstInPair", "step", "route", "mode"}


def source(filename):
    with (HERE / filename).open(encoding="utf8", newline="") as f:
        for row in csv.DictReader(f):
            yield {k: v if k in STRINGS else (float(v) if v else None) for k, v in row.items()}


def load():
    trials = list(source("sessions.csv"))
    attempts = list(source("attempts.csv"))
    by_turn = defaultdict(list)
    for a in attempts:
        assert 0 <= a["read"] <= a["input"] and a["input"] > 0
        by_turn[a["trial"], a["turn"]].append(a)
    ids = {f"{v}{n}" for v in "BP" for n in range(1, 9)} | {f"s{n}" for n in range(1, 5)}
    assert len(trials) == len(ids) and {t["trial"] for t in trials} == ids
    assert set(by_turn) == {(name, n) for name in ids for n in range(1, 6)}
    for s in trials:
        rows = [a for a in attempts if a["trial"] == s["trial"]]
        assert all(a[k] == s[k] for a in rows for k in ("version", "size", "pair", "firstInPair", "gapMs"))
        assert len(rows) == s["foregroundSse"] and sum(x["input"] for x in rows) == s["foregroundInput"]
    for group in by_turn.values():
        assert [r["step"] for r in group] == ["intake", "reply"]
        i, r = group
        assert i["bodyMs"] == r["bodyMs"] and i["decisionMs"] <= r["sendMs"] + 1
        if i["pair"]:
            for k in ("bytes", "gapMs", "pair", "firstInPair"):
                assert i[k] == by_turn["P" + str(int(i["pair"])), i["turn"]][0][k]
    return trials, list(by_turn.values())


def p90(values):
    return sorted(values)[ceil(.9 * len(values)) - 1]


def cache(calls):
    return 100 * sum(x["read"] for x in calls) / sum(x["input"] for x in calls)


def metrics(turns):
    delay = [i["bodyMs"] for i, _ in turns if i["bodyMs"] is not None]
    return median(delay), p90(delay), cache([a for t in turns for a in t])


def interval(turns):
    # Keep order, gap and spoken input paired. Resample conversations within each gap.
    paired = defaultdict(list)
    strata = defaultdict(set)
    for t in turns:
        i, _ = t
        paired[i["pair"], i["version"]].append(t)
        strata[i["gapMs"]].add(i["pair"])
    rng = Random(20261218)
    changes = []
    for _ in range(10000):
        sample = [p for ids in strata.values() for p in rng.choices(sorted(ids), k=len(ids))]
        b, p = [metrics([t for n in sample for t in paired[n, v]]) for v in "BP"]
        changes.append([y - x for x, y in zip(b, p)])
    for col in zip(*changes):
        values = sorted(col)
        yield tuple(round(values[j], 2) for j in (249, 9749))


def describe(label, turns):
    calls = [a for t in turns for a in t]
    unread = [sum(a["input"] - a["read"] for a in t) for t in turns]
    delay = [i["bodyMs"] for i, _ in turns if i["bodyMs"] is not None]
    print(label, "turns/streamed/good/<=2s", len(turns), len(delay),
          sum(i["passed"] and i["route"] == "talk" for i, _ in turns), sum(x <= 2000 for x in delay),
          "median/p90/cache%", *[round(x, 2) for x in metrics(turns)],
          "sum input/read", int(sum(x["input"] for x in calls)), int(sum(x["read"] for x in calls)),
          "median input/unread", median(sum(a["input"] for a in t) for t in turns), median(unread),
          "zero calls", sum(a["read"] == 0 for a in calls), "any zero", sum(any(a["read"] == 0 for a in t) for t in turns))
    for idx in (0, 1):
        steps = [t[idx] for t in turns]
        print(" ", steps[0]["step"], "read%", round(cache(steps), 2),
              "counts", sorted(Counter(int(a["read"]) for a in steps).items()))


def dist(label, values):
    print(" ", label, "n/median/p90", len(values), round(median(values), 2), round(p90(values), 2))


def timing(label, turns):
    print(label, "timing in ms")
    for idx in (0, 1):
        steps = [t[idx] for t in turns]
        print(steps[0]["step"], "n/read%/no read", len(steps), round(cache(steps), 2), sum(x["read"] == 0 for x in steps))
        for k in ("mode", "prepared", "sameSlot", "sameHeader", "reused", "toolPauseMs"):
            print(" ", k, dict(Counter(x[k] for x in steps)))
        print("  warmup complete by SDK send", sum(x["warmDoneMs"] is not None and x["warmDoneMs"] <= 0 for x in steps))
        for k in ("sendMs", "sessionToUserMs", "toRequestMs", "itemMs", "textMs", "completedMs",
                  "preInferenceMs", "serverMs", "tokenGapMs", "output", "reasoning"):
            dist(k, [x[k] for x in steps])
        dist("completed - server", [x["completedMs"] - x["serverMs"] for x in steps])
        dist("request since acceptance", [x["sendMs"] + x["toRequestMs"] for x in steps])
        end = "decisionMs" if idx == 0 else "bodyMs"
        dist("after text", [x[end] - x["sendMs"] - x["toRequestMs"] - x["textMs"] for x in steps])
        for key, group in [("read", lambda x: x["read"] > 0), ("other", lambda x: x["activeOther"] > 0)]:
            for value in (False, True):
                sub = [x for x in steps if group(x) == value]
                if sub:
                    dist(f"text {key}={value} cache={cache(sub):.1f}%", [x["textMs"] for x in sub])
    dist("decision", [i["decisionMs"] for i, _ in turns])
    dist("decision to next send", [r["sendMs"] - i["decisionMs"] for i, r in turns])
    dist("response", [i["bodyMs"] for i, _ in turns])
    total = [i["textMs"] + r["textMs"] for i, r in turns]
    dist("both request-to-text intervals", total)
    remainder = [i["bodyMs"] - d for (i, _), d in zip(turns, total)]
    dist("remainder", remainder)
    dist("per-call budget at 2s", [(2000 - r) / 2 for r in remainder])
    dist("reduction needed %", [100 * (d + r - 2000) / d for d, r in zip(total, remainder)])
    print("  <=2000 decision, two text waits, response", sum(i["decisionMs"] <= 2000 for i, _ in turns),
          sum(d <= 2000 for d in total), sum(i["bodyMs"] <= 2000 for i, _ in turns))
    print("  share of total", round(100 * sum(total) / sum(i["bodyMs"] for i, _ in turns), 2))


def diagnose(turns):
    calls = [x for t in turns for x in t]
    print("active version, turns 2-5, earliest response", min(i["bodyMs"] for i, _ in turns))
    print("warmups", Counter((x["step"], x["warmInput"], x["warmRead"]) for x in calls))
    ready = [a for a in calls if a["warmDoneMs"] is not None and a["warmDoneMs"] <= 0]
    print("warm by send, calls/zero reads", len(ready), sum(x["read"] == 0 for x in ready))
    print("warm input/read", sum(a["warmInput"] or 0 for a in calls), sum(a["warmRead"] or 0 for a in calls))
    for i, r in sorted(turns, key=lambda t: t[0]["bodyMs"])[:3]:
        print("fast", i["trial"], i["turn"], i["bodyMs"], i["decisionMs"], i["textMs"], r["textMs"], round(cache([i, r]), 2))
    for lo, hi in ((0, 1500), (1500, 3000), (3000, float("inf"))):
        sub = [a for a in calls if lo <= a["textMs"] < hi]
        if sub:
            print("request-to-text band", lo, hi, "n/cache%", len(sub), round(cache(sub), 2))
            for k in ("itemMs", "textMs", "completedMs", "preInferenceMs", "serverMs", "output", "reasoning"):
                dist(k, [x[k] for x in sub])
            dist("completed - server", [x["completedMs"] - x["serverMs"] for x in sub])
    # Compare complete turns, retaining no-read cases, using the weighted ratio of both calls.
    for lo, hi in ((0, 65), (65, 85), (85, 101)):
        subset = [t for t in turns if lo <= cache(t) < hi]
        if subset:
            describe(f"read {lo}-{hi}%", subset)
    for gap in (0, 3000):
        for step in ("intake", "reply"):
            sub = [a for a in calls if a["gapMs"] == gap and a["step"] == step]
            print("gap", gap, step, "other / total", sum(x["activeOther"] > 0 for x in sub), len(sub))
            dist("text", [x["textMs"] for x in sub])


def main():
    sessions, turns = load()
    print("whole sessions", len(sessions))
    for label in ("B", "P", "s"):
        group = [s for s in sessions if s["trial"][0] == label]
        print(label, {key: int(sum(s[key] for s in group)) for key in group[0] if key.startswith(("foreground", "other"))})
    for label in ("B", "P", "s", "all B"):
        group = [t for t in turns if (t[0]["version"] == "B" if label == "all B" else t[0]["trial"][0] == label)]
        for start, end in ((1, 1), (2, 2), (3, 5), (2, 5)):
            describe(f"{label} {start}-{end}", [t for t in group if start <= t[0]["turn"] <= end])
        warm = [t for t in group if t[0]["turn"] > 1]
        timing(label, warm)
        for gap in (0, 3000):
            describe(f"{label} gap={gap}", [t for t in warm if t[0]["gapMs"] == gap])
            if label in ("B", "P"):
                describe(f"{label} second gap={gap}", [t for t in warm if t[0]["gapMs"] == gap and t[0]["turn"] == 2])
        if label in ("B", "P"):
            for first in "BP":
                describe(f"{label} first={first}", [t for t in warm if t[0]["firstInPair"] == first])
    diagnose([t for t in turns if t[0]["version"] == "B" and t[0]["turn"] > 1])
    for start, end in ((2, 2), (3, 5), (2, 5)):
        paired = [t for t in turns if t[0]["pair"] and start <= t[0]["turn"] <= end]
        by_id = {(i["version"], i["pair"], i["turn"]): (i, r) for i, r in paired}
        matches = [(t, by_id["P", p, n]) for (v, p, n), t in by_id.items() if v == "B"]
        print("read difference P-B by stage", [int(sum(y[j]["read"] - x[j]["read"] for x, y in matches)) for j in (0, 1)])
        print("pairs/P faster/P more read/identical step inputs", len(matches),
              sum(y[0]["bodyMs"] < x[0]["bodyMs"] for x, y in matches),
              sum(cache(y) > cache(x) for x, y in matches),
              sum(all(a["input"] == b["input"] for a, b in zip(x, y)) for x, y in matches))
        print(f"paired P-B 95% {start}-{end} median/p90/read", list(interval(paired)))


if __name__ == "__main__":
    main()

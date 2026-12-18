"""Aggregate timings and input counts. No credentials, server, SDK or external dependencies."""
from collections import Counter, defaultdict
import csv
from math import ceil
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parent


def load(path):
    def parse(value):
        if value.lstrip("-").isdigit():
            return int(value)
        return value or None

    with path.open(encoding="utf-8") as stream:
        return [{k: parse(v) for k, v in r.items()} for r in csv.DictReader(stream)]


def rate(rows, first=False):
    a, b = ("firstInput", "firstRead") if first else ("input", "read")
    return round(100 * sum(r[b] for r in rows) / sum(r[a] for r in rows), 3)


def dist(xs):
    v = sorted(xs)
    return dict(n=len(v), min=min(v), median=median(v), p90=v[ceil(len(v) * .9) - 1],
                mean=round(mean(v), 2), within2000=sum(x <= 2000 for x in v))


def breakdown(r):
    # Events after sdkSend use relative timestamps. Only the first and last parts
    # include work outside the SDK round trip. These intervals are additive.
    a = r["preSendMs"]
    b = r["sdkConnectMs"]
    c = r["sdkWarmupDoneMs"]
    d = r["firstGenerationSendMs"]
    e = r["sdkFirstOutputMs"]
    assert 0 <= b <= c <= d <= e
    return (a, b, c-b, d-c, e-d, r["attemptMs"]-e-a)


def conversation(rows):
    groups = defaultdict(list)
    for r in rows:
        groups[(r["conversation"], r["turn"])].append(r)
    assert all(0 <= r["read"] <= r["input"] and 0 <= r["firstRead"] <= r["firstInput"] for r in rows)
    for batch in groups.values():
        assert batch[0]["stage"] == "intake" and batch[-1]["stage"] == "reply"
        assert all(r["correct"] and r["route"] == "talk" and r["bodyMs"] for r in batch)
    print("turns", len(groups), "attempts", len(rows), "input", sum(r["input"] for r in rows),
          "read", sum(r["read"] for r in rows), "rate", rate(rows), "firstRate", rate(rows, True))
    print("body", dist([rs[0]["bodyMs"] for rs in groups.values()]))
    for stage in ["intake", "intake_history", "reply"]:
        sub = [r for r in rows if r["stage"] == stage]
        if not sub:
            continue
        time = lambda field: [r[field] for r in sub]
        print(stage, "n", len(sub), "rate", rate(sub), "first", rate(sub, True),
              "firstReads", dict(Counter(time("firstRead"))), "prepared", sum(time("prepared")),
              "multiple", sum(v > 1 for v in time("usageUpdates")))
        print("  attempt", dist(time("attemptMs")), "generationSent", dist(time("firstGenerationSendMs")))
        print("  firstSDKOutput", dist(time("sdkFirstOutputMs")), "firstGenerationTTFT", dist(time("firstGenerationTtftMs")))
        if stage == "intake":
            cols = list(zip(*(breakdown(r) for r in sub)))
            print("  beforeSDK/connect/warmup/dispatch/output/finish",
                  [round(mean(c), 2) for c in cols], [median(c) for c in cols])
            print("  inputStart to request", dist([r["firstGenerationSendMs"] - r["sdkInputStartMs"] for r in sub]))
        if stage == "reply":
            print("  ready on send", sum(t < 0 for t in time("sdkWarmupDoneMs")))
    if not all(r["turn"] > 1 for r in rows):
        return
    for batch in groups.values():
        assert all(r["sameThread"] and r["sameHead"] for r in [batch[0], batch[-1]])
        assert batch[-1]["priorLogPrefix"] and batch[-1]["prepared"]
    print("subtract waiting until first generation (arithmetic only)",
          dist([rs[0]["bodyMs"]-sum(max(0, r["firstGenerationSendMs"]) for r in rs) for rs in groups.values()]))
    print("sum of first-generation TTFT for intake and reply",
          dist([rs[0]["firstGenerationTtftMs"]+rs[-1]["firstGenerationTtftMs"] for rs in groups.values()]))


def probe(rows):
    assert all(r["correct"] == "True" and 0 <= r["read"] <= r["input"] for r in rows)
    for kind in ["seed", "endOnly", "extend", "extend2", "repeat", "append"]:
        sub = [r for r in rows if r["kind"] == kind]
        if sub:
            print(kind, len(sub), "rate", rate(sub), "reads", dict(Counter(r["read"] for r in sub)),
                  "median dispatch / first / uncached",
                  [median(r[f] for r in sub) for f in ["gen", "first"]],
                  median(r["input"] - r["read"] for r in sub))
    if rows[0]["series"] == "shape":
        pairs = defaultdict(dict)
        for r in rows:
            pairs[r["group"]][r["kind"]] = r
        for p in pairs.values():
            assert p["append"]["read"] == p["repeat"]["read"]
            assert p["append"]["input"] == p["repeat"]["input"] + 27
            assert p["seed"]["input"] == p["endOnly"]["input"]
        print("faster append", sum(p["append"]["first"] < p["repeat"]["first"] for p in pairs.values()))


if __name__ == "__main__":
    turns = load(ROOT / "turns.csv")
    probes = load(ROOT / "probe.csv")
    for label, ids in [("delivery", {1, 2, 3, 4}), ("prefix", {5, 6}), ("all", set(range(1, 7)))]:
        for part, seq in [("first", {1}), ("second", {2}), ("later", {3,4,5}), ("warm", {2,3,4,5})]:
            print(label, part)
            conversation([r for r in turns if r["conversation"] in ids and r["turn"] in seq])
    for name in ["control", "shape"]:
        print(name)
        probe([r for r in probes if r["series"] == name])
    assert len(turns) == 63 and len(probes) == 70
    before = load(ROOT.parent / "llm-thread-preparation-retest-2026-12-18" / "attempts.csv")
    for name, rows in [("prior B", before), ("current", turns)]:
        for steps in [("intake",), ("reply",), ("intake", "reply"), ("intake", "reply", "intake_history")]:
            sub = [r for r in rows if r.get("version", "B") == "B" and r["turn"] > 1 and r["stage"] in steps]
            hit = [r for r in sub if r["firstRead"] > 0]
            missing = sum(r["firstInput"] for r in sub if r["firstRead"] == 0)
            uncached = sum(r["firstInput"] - r["firstRead"] for r in sub)
            print(name, steps, "zero/attempts", len(sub) - len(hit), len(sub), "rate", rate(sub, True),
                  "nonzero rate", rate(hit, True), "uncached in zero reads", missing, "of", uncached)

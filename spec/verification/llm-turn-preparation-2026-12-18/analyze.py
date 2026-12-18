"""Recompute the paired conversation, timing and synthetic history comparisons locally."""

import csv
import math
import random
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent
ARMS = "ABC"


def table(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            yield {k: int(v) if v.lstrip("-").isdigit() else v for k, v in row.items()}


def p90(values):
    return sorted(values)[math.ceil(len(values) * 0.9) - 1]


def rate(rows):
    observed = [r for r in rows if r["input"] != ""]
    return 100 * sum(r["read"] for r in observed) / sum(r["input"] for r in observed)


def unmeasured(rows):
    return {(r["group"], r["turn"]) for r in rows if r["input"] == ""}


def summary(rows, missing):
    times = [r["bodyMs"] for r in rows if r["ordinal"] == 1]
    measured = [r for r in rows if (r["group"], r["turn"]) not in missing]
    missed = sum(r["input"] - r["read"] for r in measured)
    return median(times), p90(times), rate(measured), missed / sum(r["ordinal"] == 1 for r in measured)


def stages(rows):
    for stage in ("intake", "reply"):
        calls = [r for r in rows if r["stage"] == stage]
        measured = [r for r in calls if r["generationMs"] != ""]
        print(" ", stage, "n / prepared / same thread / same head / zero / read% / attempt ms",
              len(calls), sum(r["prepared"] for r in calls), sum(r["sameSlot"] == 1 for r in calls),
              sum(r["sameHead"] == 1 for r in calls), sum(r["firstRead"] == 0 for r in calls),
              round(rate(calls), 2), median(r["attemptMs"] for r in calls if r["attemptMs"] != ""))
        if measured:
            fields = ("connectMs", "warmMs", "resolveMs", "userMs", "generationMs", "firstTtftMs", "firstOutputMs")
            print("  traced n", len(measured), " ".join(
                f"{name}={median(vals)}" for name in fields
                if (vals := [r[name] for r in measured if r[name] != ""])))
            print("  prepared before send / resolve to input / input to generation (ms)",
                  sum(r["warmMs"] != "" and r["warmMs"] < 0 for r in measured),
                  *(median(gaps) if gaps else None for gaps in (
                      [r["userMs"] - r["resolveMs"] for r in measured if r["userMs"] != "" and r["resolveMs"] != ""],
                      [r["generationMs"] - r["userMs"] for r in measured if r["userMs"] != ""],
                  )))


def comparison(rows, detail=False):
    missing = unmeasured(rows)
    for arm in ARMS:
        calls = [r for r in rows if r["arm"] == arm]
        first = [r for r in calls if r["ordinal"] == 1]
        if not first:
            continue
        print(arm, "n / median / p90 (ms) / read% / uncached per turn / <=2s / calls",
              len(first), *(round(x, 2) for x in summary(calls, missing)),
              sum(r["bodyMs"] <= 2000 for r in first), len(calls))
        if detail:
            stages(calls)
            print(" observed input / read / output",
                  *(sum(r[k] for r in calls if r[k] != "") for k in ("input", "read", "output")))
            traced = defaultdict(list)
            for r in calls:
                if r["group"] > 6:
                    traced[r["group"], r["turn"]].append(r)
            clean = [a for a in traced.values() if [r["stage"] for r in a] == ["intake", "reply"]
                     and all(r["updates"] == 1 and r["firstTtftMs"] != "" and r["generationMs"] != "" for r in a)]
            if clean:
                print(" traced single generation pairs / combined TTFT / body less generation wait (ms)",
                      len(clean), median(sum(r["firstTtftMs"] for r in a) for a in clean),
                      median(a[0]["bodyMs"] - sum(r["generationMs"] for r in a) for a in clean))


def bootstrap(rows):
    # Sample whole conversations with the three arms kept together, within each length.
    rng = random.Random(20261218)
    missing = unmeasured(rows)
    groups = defaultdict(lambda: defaultdict(list))
    strata = defaultdict(set)
    for r in rows:
        groups[r["group"]][r["arm"]].append(r)
        strata[r["length"]].add(r["group"])
    samples = defaultdict(list)
    for _ in range(10000):
        keys = [key for s in strata.values() for key in rng.choices(sorted(s), k=len(s))]
        vals = {arm: summary([r for key in keys for r in groups[key][arm]], missing) for arm in ARMS}
        for base, trial in ("AB", "AC", "BC"):
            samples[base, trial].append([y - x for x, y in zip(vals[base], vals[trial])])
    for (base, trial), differences in samples.items():
        print(f"{trial} minus {base}, 95% intervals (median, p90, pp, uncached)",
              [(round(q[249], 2), round(q[9749], 2)) for q in map(sorted, zip(*differences))])


def complete_groups(rows):
    arms = Counter(r["group"] for r in rows)
    return [r for r in rows if arms[r["group"]] == len(ARMS)]


def run():
    raw = list(table("attempts.csv"))
    started = [r for r in raw if r["ordinal"] == 1]
    assert len({(r["group"], r["turn"], r["arm"]) for r in started}) == len(started)
    assert all(0 <= r["read"] <= r["input"] and 0 <= r["firstRead"] <= r["firstInput"]
               if r["updates"] else r["read"] == r["input"] == r["firstRead"] == r["firstInput"] == ""
               for r in raw)
    good = Counter((r["group"], r["turn"]) for r in started
                   if r["route"] == "talk" and r["correct"] and r["bodyMs"] != "")
    all_rows = [r for r in raw if r["turn"] > 1]
    valid = [r for r in all_rows if good[r["group"], r["turn"]] == len(ARMS)]
    print("total turns / calls", len(started), len(raw))
    print("route and correctness", Counter((r["arm"], r["route"], r["correct"]) for r in started))
    for a in ARMS:
        part = [r for r in all_rows if r["arm"] == a]
        print(a, "all continued calls / read% / input / cached / output", Counter(r["stage"] for r in part),
              round(rate(part), 2), *(sum(r[k] for r in part if r[k] != "") for k in ("input", "read", "output")))
    print("matched turns 2-5")
    print("unmeasured turns excluded only from paired token metrics", sorted(unmeasured(valid)))
    comparison(valid, True)
    bootstrap(valid)
    simple = Counter((r["group"], r["turn"]) for r in valid if r["stage"] in ("intake", "reply"))
    counts = Counter((r["group"], r["turn"]) for r in valid)
    print("all three arms have only intake and reply")
    comparison([r for r in valid if simple[r["group"], r["turn"]] == counts[r["group"], r["turn"]] == 6])
    for arm in ARMS:
        part = [r for r in raw if r["arm"] == arm]
        print(arm, "intake/reply reverts started / prepared leases / first read totals including zero",
              sum(r["prepareIntake"] for r in part), sum(r["prepareReplyMs"] != "" for r in part),
              sum(r["prepared"] for r in part))
        for stage in ("intake", "reply"):
            print(" ", stage, Counter(r["firstRead"] for r in part if r["turn"] > 1 and r["stage"] == stage))
    for label, subset in [
        ("second turn", [r for r in valid if r["turn"] == 2]),
        ("third to fifth", [r for r in valid if r["turn"] > 2]),
        ("short", [r for r in valid if r["length"] == "short"]),
        ("long", [r for r in valid if r["length"] == "long"]),
        ("first block", [r for r in valid if r["group"] <= 6]),
        ("second block", [r for r in valid if r["group"] > 6]),
    ]:
        print(label)
        comparison(subset)
    if (ROOT / "connections.csv").exists():
        counts = complete_groups(list(table("connections.csv")))
        for a in ARMS:
            part = [r for r in counts if r["arm"] == a]
            print(a, "observed connection / warmup / warmup input / generation events",
                  *(sum(r[k] for r in part) for k in ("connections", "warm", "warmTokens", "sse")))
    if (ROOT / "slots.csv").exists():
        slots = complete_groups(list(table("slots.csv")))
        for row in slots:
            part = [r for r in raw if (r["group"], r["arm"]) == (row["group"], row["arm"])]
            if all(r["updates"] for r in part):
                assert sum(r["input"] for r in part) == row["foregroundInput"]
        for a in ARMS:
            part = [r for r in slots if r["arm"] == a]
            calls = [r for r in raw if r["arm"] == a and r["group"] in {x["group"] for x in part}]
            print(a, "main websocket connections / warmups / no subsequent generation / extra warm input / other generation events",
                  sum(r["foregroundConnections"] for r in part), sum(r["foregroundWarm"] for r in part),
                  sum(r["foregroundWarm"] for r in part) - sum(r["warmMs"] != "" for r in calls),
                  sum(r["foregroundWarmTokens"] for r in part) - sum(r["warmInput"] or 0 for r in calls),
                  sum(r["sse"] for r in counts if r["arm"] == a and r["group"] in {x["group"] for x in part})
                  - sum(r["foregroundSse"] for r in part))
    if (ROOT / "frames.csv").exists():
        units = list(table("frames.csv"))
        assert len(units) == 54 and len({(r["group"], r["index"], r["code"]) for r in units}) == 54
        print("all probe calls / correct", len(units), sum(r["correct"] for r in units))
        for arm in "SPE":
            part = [r for r in units if r["code"] == arm and r["index"] > 1]
            print(arm, "probe n / correct / median / p90 (ms) / read% / input / uncached",
                  len(part), sum(r["correct"] for r in part), median(r["ms"] for r in part),
                  p90([r["ms"] for r in part]), round(rate(part), 2), sum(r["input"] for r in part),
                  sum(r["input"] - r["read"] for r in part))
            print("  zero / read% without first group", sum(r["read"] == 0 for r in part),
                  round(rate([r for r in part if r["group"] > 1]), 2))


if __name__ == "__main__":
    run()

"""Recompute the paired conversation, timing and long-message comparisons locally."""

import csv
import math
import random
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent


def table(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            yield {k: int(v) if v.lstrip("-").isdigit() else v for k, v in row.items()}


def p90(values):
    return sorted(values)[math.ceil(len(values) * 0.9) - 1]


def rate(rows):
    observed = [r for r in rows if r["input"] != ""]
    if not observed:
        return float("nan")
    return 100 * sum(r["read"] for r in observed) / sum(r["input"] for r in observed)


def unmeasured(rows):
    return {(r["group"], r["turn"]) for r in rows if r["input"] == ""}


def summary(rows, missing):
    times = [r["bodyMs"] for r in rows if r["ordinal"] == 1]
    measured = [r for r in rows if (r["group"], r["turn"]) not in missing]
    missed = sum(r["input"] - r["read"] for r in measured)
    n = sum(r["ordinal"] == 1 for r in measured)
    return median(times), p90(times), rate(measured), missed / n if n else float("nan")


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


def comparison(rows, arms, detail=False):
    missing = unmeasured(rows)
    for arm in arms:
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
                traced[r["group"], r["turn"]].append(r)
            clean = [a for a in traced.values() if [r["stage"] for r in a] == ["intake", "reply"]
                     and all(r["updates"] == 1 and r["firstTtftMs"] != "" and r["generationMs"] != "" for r in a)]
            for label, subset in (("any zero", [a for a in clean if any(r["read"] == 0 for r in a)]),
                                  ("both read", [a for a in clean if all(r["read"] > 0 for r in a)])):
                if subset:
                    print(" ", label, "n / median / read% / min",
                          len(subset), median(a[0]["bodyMs"] for a in subset),
                          round(rate([r for a in subset for r in a]), 2), min(a[0]["bodyMs"] for a in subset))
            if clean:
                print(" matched best body / minimum combined generation to first output (ms)",
                      min(a[0]["bodyMs"] for a in clean), min(sum(r["firstTtftMs"] for r in a) for a in clean))
                print(" traced single generation pairs / combined TTFT / body less generation wait (ms)",
                      len(clean), median(sum(r["firstTtftMs"] for r in a) for a in clean),
                      median(a[0]["bodyMs"] - sum(r["generationMs"] for r in a) for a in clean))


def bootstrap(rows, arms, pairs):
    # Sample whole conversations with the arms kept together, within each length.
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
        vals = {arm: summary([r for key in keys for r in groups[key][arm]], missing) for arm in arms}
        for base, trial in pairs:
            samples[base, trial].append([y - x for x, y in zip(vals[base], vals[trial])])
    for (base, trial), differences in samples.items():
        print(f"{trial} minus {base}, 95% intervals (median, p90, pp, uncached)",
              [(round(q[249], 2), round(q[9749], 2)) for q in map(sorted, zip(*differences))])


def matched(rows, arms, simple=False, complete=False, through_current=False):
    episodes = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if r["arm"] in arms:
            episodes[r["group"], r["turn"]][r["arm"]].append(r)
    valid = set()
    for key, by_arm in episodes.items():
        if set(by_arm) != set(arms):
            continue
        turns = [a[0] for a in by_arm.values()]
        if any(r["route"] != "talk" or not r["correct"] or r["bodyMs"] == "" for r in turns):
            continue
        if simple and any([r["stage"] for r in a] != ["intake", "reply"]
                          or any(r["updates"] != 1 for r in a) for a in by_arm.values()):
            continue
        valid.add(key)
    # A wrong or missing earlier answer changes history even if the current answer is correct.
    return [r for r in rows if r["arm"] in arms and r["turn"] > 1
            and (r["group"], r["turn"]) in valid
            and (not complete or all((r["group"], t) in valid for t in range(1, 6)))
            and (not through_current or all((r["group"], t) in valid for t in range(1, r["turn"])))]


def report(arms, raw):
    groups = {r["group"] for r in raw}
    has_control = any(r["arm"] == "F" for r in raw)
    variants = arms + "F" if has_control else arms
    print("arms / groups", arms, sorted(groups))
    started = [r for r in raw if r["ordinal"] == 1]
    assert len({(r["group"], r["turn"], r["arm"]) for r in started}) == len(started)
    for group in groups:
        part = [r for r in started if r["group"] == group]
        expected = set(arms + ("F" if has_control and part[0]["length"] == "long" else ""))
        for t in range(1, 6):
            turns = [r for r in part if r["turn"] == t]
            assert {r["arm"] for r in turns} == expected
            assert len({r["userBytes"] for r in turns}) == 1
            assert {r["position"] for r in turns} == set(range(1, len(expected) + 1))
    assert all(0 <= r["read"] <= r["input"] and 0 <= r["firstRead"] <= r["firstInput"]
               if r["updates"] else r["read"] == r["input"] == r["firstRead"] == r["firstInput"] == ""
               for r in raw)
    print("turns / calls / missing", len(started), len(raw), sorted(unmeasured(raw)))
    print("route and correctness", Counter((r["arm"], r["route"], r["correct"]) for r in started))
    print("nonstandard", [(r["group"], r["arm"], r["turn"], r["route"]) for r in started
                          if r["route"] != "talk" or not r["correct"] or r["bodyMs"] == ""])
    print("correct target values at turns 2 and 5",
          Counter((r["arm"], r["length"], r["correct"]) for r in started if r["turn"] in (2, 5)))
    print("frame use", Counter((r["arm"], r["framed"]) for r in raw))
    for arm in variants:
        calls = [r for r in raw if r["arm"] == arm]
        if not calls:
            continue
        part = [r for r in calls if r["turn"] > 1]
        print(arm, "all continued calls / read% / input / cached / output", Counter(r["stage"] for r in part),
              round(rate(part), 2), *(sum(r[k] for r in part if r[k] != "") for k in ("input", "read", "output")))
        print("  intake/reply preparations started / prepared leases", sum(r["prepareIntake"] for r in calls),
              sum(r["prepareReplyMs"] != "" for r in calls), sum(r["prepared"] for r in calls))
        stages(part)
        print(" same thread + same head but no first read",
              Counter(r["stage"] for r in part if r["sameSlot"] == r["sameHead"] == 1 and r["firstRead"] == 0))
        answered = [r["bodyMs"] for r in part if r["ordinal"] == 1 and r["bodyMs"] != "" and r["correct"]]
        if answered:
            print(" all correct streamed body n / median / p90 / best / <= 2s",
                  len(answered), median(answered), p90(answered), min(answered), sum(t <= 2000 for t in answered))
        for stage in ("intake", "reply"):
            for length in ("short", "long"):
                values = [r["firstRead"] for r in part if r["length"] == length and r["stage"] == stage]
                if values:
                    print("  first reads", stage, length, Counter(values))
    valid = matched(raw, arms)
    print("matched turns 2-5 / token-missing pairs", sorted(unmeasured(valid)))
    comparison(valid, arms, True)
    for label, subset in [
        ("second turn", [r for r in valid if r["turn"] == 2]),
        ("third to fifth", [r for r in valid if r["turn"] > 2]),
        ("short", [r for r in valid if r["length"] == "short"]),
        ("long", [r for r in valid if r["length"] == "long"]),
        ("only one generation each for intake and reply", matched(raw, arms, simple=True)),
        ("all correct through the current turn", matched(raw, arms, through_current=True)),
        ("complete correct conversations only", matched(raw, arms, complete=True)),
        ("turns 3-5 all correct through current", [r for r in matched(raw, arms, through_current=True) if r["turn"] > 2]),
    ]:
        print(label)
        comparison(subset, arms)
    if has_control:
        with_control = "AF" + arms[1:]
        long = matched(raw, with_control)
        print("long with uncapped control")
        comparison(long, arms=with_control)
        print("long with uncapped control, all correct through the current turn")
        comparison(matched(raw, with_control, through_current=True), arms=with_control)
        print("long with uncapped control, complete correct conversations only")
        comparison(matched(raw, with_control, complete=True), arms=with_control)
    slots = [r for r in table("slots.csv") if r["group"] in groups]
    counts = [r for r in table("connections.csv") if r["group"] in groups]
    for row in slots:
        calls = [r for r in raw if (r["group"], r["arm"]) == (row["group"], row["arm"])]
        if all(r["updates"] for r in calls):
            assert sum(r["input"] for r in calls) == row["foregroundInput"]
    for arm in variants:
        print(arm, "whole connections / warm events / warm input / generations",
              *(sum(r[k] for r in counts if r["arm"] == arm) for k in ("connections", "warm", "warmTokens", "sse")))
        print(arm, "foreground connections / warm / warm input / generations / input / other input / other read",
              *(sum(r[k] for r in slots if r["arm"] == arm) for k in ("foregroundConnections", "foregroundWarm",
                "foregroundWarmTokens", "foregroundSse", "foregroundInput", "otherInput", "otherRead")))
    if len(arms) == 2 and len(groups) >= 4:
        print("neutral comparison without first pair (local tests were finishing)")
        comparison([r for r in valid if r["group"] != min(groups)], arms)
        bootstrap(valid, arms, [arms])
    elif len(groups) >= 6 and has_control:
        first, both = arms[1:]
        bootstrap(valid, arms, ("A" + first, "A" + both, first + both))
        bootstrap(long, with_control, ("AF", "F" + first, "F" + both))


if __name__ == "__main__":
    records = list(table("attempts.csv"))
    for block, variants in (("all", "AHC"), ("inline", "AIJ"), ("neutral", "AJ")):
        rows = [r for r in records if r["block"] == block]
        if rows:
            report(variants, rows)

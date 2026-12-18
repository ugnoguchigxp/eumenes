"""Recompute the paired estimates from attempts.csv. Uses Python 3.9+ and no network."""
import csv
import json
import math
import random
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean, median

COLUMNS = {"length", "order", "version", "status", "route", "stage", "mode"}
VERSIONS = ("A", "B")
SEED = 20261218


def percentile(values, q):
    """Nearest rank, consistent with the original p90."""
    return sorted(values)[math.ceil(q * len(values)) - 1] if values else None


def regular(t):
    return (t["status"] == "completed" and t["correct"] == 1
            and t["route"] == "talk" and t["bodyMs"] is not None)


def load(path):
    grouped = defaultdict(list)
    with path.open(newline="") as f:
        for row in csv.DictReader(f):
            r = {k: v if k in COLUMNS else int(v) if v else None for k, v in row.items()}
            grouped[(r["pair"], r["turn"], r["version"])].append(r)
    turns = {}
    for key, attempts in grouped.items():
        t = attempts[0]
        assert [r["ordinal"] for r in attempts] == list(range(1, len(attempts) + 1))
        for r in attempts:
            assert all(r[k] == t[k] for k in ("status", "length", "order", "route", "bodyMs", "correct"))
            assert 0 <= r["read"] <= r["input"] and 0 < r["firstInput"] <= r["input"]
            assert 0 <= r["firstRead"] <= min(r["firstInput"], r["read"])
        sums = {k: sum(r[k] for r in attempts)
                for k in ("input", "read", "output", "firstInput", "firstRead")}
        turns[key] = {**t, **sums, "uncached": sums["input"] - sums["read"], "steps": attempts}
    pairs = {}
    for pair in sorted({k[0] for k in turns}):
        clean = True
        for n in range(1, 6):
            a, b = (turns[pair, n, v] for v in VERSIONS)
            assert (a["length"], a["order"]) == (b["length"], b["order"])
            clean = clean and regular(a) and regular(b)
            a["clean"] = b["clean"] = clean
            pairs[pair, n] = (a, b)
    assert len(turns) == len(pairs) * 2
    return pairs


def metrics(turns):
    timing = [t["bodyMs"] for t in turns if t["bodyMs"] is not None]
    total = sum(t["input"] for t in turns)
    read = sum(t["read"] for t in turns)
    first_input = sum(t["firstInput"] for t in turns)
    first_read = sum(t["firstRead"] for t in turns)
    return {
        "turns": len(turns), "streamed": len(timing),
        "p50_ms": median(timing) if timing else None, "p90_ms": percentile(timing, .9),
        "cache_pct": read * 100 / total if total else None, "uncached": total - read,
        "input": total, "read": read, "output": sum(t["output"] for t in turns),
        "uncached_p50": median(t["uncached"] for t in turns) if turns else None,
        "input_p50": median(t["input"] for t in turns) if turns else None,
        "first_pct": 100 * first_read / first_input if first_input else None,
        "under_65": sum(t["read"] * 100 < 65 * t["input"] for t in turns),
    }


def describe(matches):
    stats = {v: metrics([p[i] for p in matches]) for i, v in enumerate(VERSIONS)}
    differences = [b["bodyMs"] - a["bodyMs"] for a, b in matches
                   if a["bodyMs"] is not None and b["bodyMs"] is not None]
    stats["faster_B"] = sum(x < 0 for x in differences)
    stats["median_paired_ms"] = median(differences) if differences else None
    return stats


def time_slices(turns):
    """Exact partition on the clock of the backend. Add means, not medians."""
    pairs = [(t["bodyMs"], next(r["sdkSendMs"] for r in t["steps"] if r["stage"] == "reply"))
             for t in turns if any(r["stage"] == "reply" for r in t["steps"])]
    if not pairs:
        return {}
    assert all(0 <= start <= body for body, start in pairs)
    return {
        "n": len(pairs),
        "mean_before_reply_ms": mean(start for body, start in pairs),
        "mean_reply_to_body_ms": mean(body - start for body, start in pairs),
        "mean_body_ms": mean(body for body, start in pairs),
    }


def stages(turns):
    groups = defaultdict(list)
    for t in turns:
        for r in t["steps"]:
            groups[r["stage"]].append(r)
    summary = {}
    for name, rows in groups.items():
        summary[name] = {
            "n": len(rows),
            "same_thread": sum(r["sameThread"] == 1 for r in rows),
            "same_head": sum(r["sameInstructionsAndFormat"] == 1 for r in rows),
            "first_zero": sum(r["firstRead"] == 0 for r in rows),
            "zero": sum(r["read"] == 0 for r in rows),
            "multiple": sum(r["usageUpdates"] > 1 for r in rows),
            "input": sum(r["input"] for r in rows),
            "read": sum(r["read"] for r in rows),
            "cache_pct": 100 * sum(r["read"] for r in rows) / sum(r["input"] for r in rows),
            "first_pct": 100 * sum(r["firstRead"] for r in rows) / sum(r["firstInput"] for r in rows),
            "first_output_ms": median(r["sdkFirstOutputMs"] for r in rows),
            "first_output_by_first_read_ms": {
                label: median(sample) if sample else None
                for hit, label in [(True, "nonzero"), (False, "zero")]
                for sample in [[r["sdkFirstOutputMs"] for r in rows if (r["firstRead"] > 0) == hit]]
            },
            "attempt_ms": median(r["attemptMs"] for r in rows),
        }
    return summary


def equal_first_requests(pairs):
    """Descriptive subset only, matching measured counts does not fix provider load."""
    def request(t):
        step = next((r for r in t["steps"] if r["stage"] == "reply"), None)
        if step and step["usageUpdates"] == 1:
            return step

    groups = defaultdict(list)
    for a, b in pairs:
        left, right = request(a), request(b)
        if not left or not right:
            continue
        if (left["firstInput"], left["firstRead"]) != (right["firstInput"], right["firstRead"]):
            continue
        for key in ["any", str(left["firstRead"])]:
            groups[key].append((left["sdkFirstOutputMs"], right["sdkFirstOutputMs"]))
    return {
        key: dict(pairs=len(values), A_ms=median(a for a, b in values),
                  B_ms=median(b for a, b in values), B_faster=sum(b < a for a, b in values))
        for key, values in groups.items()
    }


def section_counts(turns):
    replies = [r for t in turns for r in t["steps"] if r["stage"] == "reply"]
    repeated = [r for r in replies if r.get("priorLogPrefix") is not None]
    return {k: sum(r[k] for r in repeated)
            for k in ("sameMemory", "priorLogPrefix", "sameCurrent", "sameState")}


def first_reads(turns):
    buckets = defaultdict(Counter)
    for t in turns:
        when = "second" if t["turn"] == 2 else "later"
        for r in t["steps"]:
            key = f"{t['length']}_{when}_{r['stage']}"
            buckets[key][r["firstRead"]] += 1
    return buckets


def estimates(turns):
    """The cache fraction is token-weighted. All four turns of a pair stay together."""
    times = [t["bodyMs"] for t in turns if t["bodyMs"] is not None]
    share = 100 * sum(t["read"] for t in turns) / sum(t["input"] for t in turns)
    return median(times), percentile(times, .90), share, median(t["uncached"] for t in turns)


def bootstrap(pairs, select, repetitions):
    by_pair = defaultdict(list)
    strata = defaultdict(list)
    for (pair, n), (a, b) in pairs.items():
        if n == 1:
            strata[a["length"], a["order"]].append(pair)
        if select(n, a, b):
            by_pair[pair].append((a, b))

    def difference(sample):
        a, b = zip(*(p for pair in sample for p in by_pair[pair]))
        return [y - x for x, y in zip(estimates(a), estimates(b))]

    rng = random.Random(SEED)
    observed = difference(list(by_pair))
    changes = []
    for _ in range(repetitions):
        ids = [i for block in strata.values() for i in rng.choices(block, k=len(block))]
        changes.append(difference(ids))
    names = ("p50_ms", "p90_ms", "cache_points", "uncached_p50")
    return {key: [point, percentile(values, .025), percentile(values, .975)]
            for key, point, values in zip(names, observed, zip(*changes))}


def analyze(pairs, repetitions=10000):
    first = [p for (_, n), p in pairs.items() if n == 1]
    warm = [p for (_, n), p in pairs.items() if n > 1]
    common = [(a, b) for a, b in warm if regular(a) and regular(b)]
    subsets = {
        "first_all": first, "warm_all": warm, "warm_matched": common,
        "second": [p for p in common if p[0]["turn"] == 2],
        "later": [p for p in common if p[0]["turn"] >= 3],
        "clean_history": [p for p in common if p[0]["clean"]],
        "two_steps": [p for p in common if all([r["stage"] for r in t["steps"]] ==
                      ["intake", "reply"] for t in p)],
    }
    subsets["one_update_per_step"] = [
        p for p in subsets["two_steps"] if all(r["usageUpdates"] == 1 for t in p for r in t["steps"])
    ]
    for k in ("short", "long", "AB", "BA"):
        subsets[k] = [p for p in common if k in (p[0]["length"], p[0]["order"])]
    for start in (1, 11, 21):
        subsets[f"pairs_{start}_to_{start+9}"] = [p for p in common
                                                  if start <= p[0]["pair"] < start + 10]
    results = {name: describe(matches) for name, matches in subsets.items()}
    for i, v in enumerate(VERSIONS):
        all_turns = [p[i] for p in pairs.values()]
        steps = [r for t in all_turns for r in t["steps"]]
        used = [r for r in steps if r["preparedForTurn"] is not None]
        current = [r for r in used if r["preparedForTurn"] == r["turn"]]
        results[v] = {
            "overall": metrics(all_turns),
            "matched_time": time_slices([p[i] for p in common]),
            "warm_second_all": metrics([p[i] for p in warm if p[i]["turn"] == 2]),
            "warm_later_all": metrics([p[i] for p in warm if p[i]["turn"] > 2]),
            "correct": sum(t["correct"] for t in all_turns),
            "routes": dict(Counter(t["route"] for t in all_turns)),
            "attempts": len(steps),
            "elapsed_ms": sum(t["turnElapsedMs"] for t in all_turns),
            "starts": sum(r["prepareStartMs"] is not None for r in steps),
            "used": len(used), "same_turn": len(current),
            "lead_ms": median(r["prepareLeadMs"] for r in current) if current else None,
            "matched_stages": stages([p[i] for p in common]),
            "warm_stages": stages([p[i] for p in warm]),
            "warm_sections": section_counts([p[i] for p in warm]),
            "warm_first_reads": first_reads([p[i] for p in warm]),
        }
    results["same_reply_counts"] = equal_first_requests(common)
    results["exceptions"] = [
        [t["pair"], t["version"], t["turn"], t["route"], t["correct"], t["bodyMs"]]
        for pair in pairs.values() for t in pair if not regular(t)
    ]
    if repetitions:
        for name, target in [("warm", lambda n: n >= 2), ("second", lambda n: n == 2),
                             ("later", lambda n: n >= 3)]:
            results[name + "_interval"] = bootstrap(
                pairs, lambda n, a, b: target(n) and regular(a) and regular(b), repetitions)
    return results


if __name__ == "__main__":
    data = load(Path(__file__).with_name("attempts.csv"))
    assert len(data) == 150, "Expected 30 pairs of five turns"
    print(json.dumps(analyze(data), indent=2))

"""Recompute the serial, paired CLI comparison from counters only. Python 3.10+."""

import csv
from collections import Counter, defaultdict
from math import ceil
from pathlib import Path
from random import Random
from statistics import mean, median

HERE = Path(__file__).resolve().parent
LABELS = {"arm", "length", "route", "stage", "mode"}


def load():
    rows = defaultdict(list)
    with (HERE / "attempts.csv").open(encoding="utf8", newline="") as f:
        for raw in csv.DictReader(f):
            item = {k: (v if k in LABELS else (float(v) if v else None)) for k, v in raw.items()}
            key = item["pair"], item["turn"], item["arm"]
            assert 0 <= item["read"] <= item["input"] and item["input"] > 0
            assert item["ordinal"] == 1 + len(rows[key])
            rows[key].append(item)
    assert set(rows) == {(p, t, a) for p in range(1, 9) for t in range(1, 6) for a in "AB"}
    with (HERE / "sessions.csv").open(encoding="utf8", newline="") as f:
        sessions = list(csv.DictReader(f))
    assert len(sessions) == len({(s["pair"], s["arm"]) for s in sessions}) == 16
    for s in sessions:
        attempts = [x for t in range(1, 6) for x in rows[int(s["pair"]), t, s["arm"]]]
        assert len(attempts) == int(s["foregroundSse"])
        assert sum(x["input"] for x in attempts) == int(s["foregroundInput"])
    for arm in "AB":
        group = [s for s in sessions if s["arm"] == arm]
        print(arm, "whole sessions: generations / input / warmups / warm input / other unread",
              *[sum(int(s[k]) for s in group)
                for k in ("foregroundSse", "foregroundInput", "foregroundWarm", "foregroundWarmTokens")],
              sum(int(s["otherInput"]) - int(s["otherRead"]) for s in group))
    pairs = []
    for p in range(1, 9):
        for t in range(1, 6):
            group = [rows[p, t, arm] for arm in "AB"]
            a, b = (items[0] for items in group)
            assert a["bytes"] == b["bytes"] and a["length"] == b["length"]
            assert a["order"] + b["order"] == 3
            for items in group:
                for field in ("bodyMs", "decisionMs", "route", "correct"):
                    assert len({x[field] for x in items}) == 1
            pairs.append(group)
    return pairs


def p90(xs):
    return sorted(xs)[ceil(.9 * len(xs)) - 1]


def cache(rows):
    return 100 * sum(x["read"] for x in rows) / sum(x["input"] for x in rows)


def aggregate(items):
    body = [c[0]["bodyMs"] for c in items if c[0]["bodyMs"] is not None]
    calls = [x for c in items for x in c]
    return median(body), p90(body), cache(calls)


def intervals(pairs, samples=10000):
    # Resample whole conversations. Carry both versions and all selected turns along.
    by_pair = defaultdict(list)
    for case in pairs:
        by_pair[case[0][0]["pair"]].append(case)
    rng = Random(20261218)
    blocks = list(by_pair.values())
    diffs = []
    for _ in range(samples):
        chosen = [case for b in rng.choices(blocks, k=len(blocks)) for case in b]
        a, b = map(aggregate, zip(*chosen))
        diffs.append([y - x for x, y in zip(a, b)])
    return [(round(s[int(samples * .025)], 2), round(s[ceil(samples * .975) - 1], 2))
            for s in map(sorted, zip(*diffs))]


def ready(x):
    return x["prepared"] and x["warmMs"] is not None and x["warmMs"] < 0


def by_stage(items):
    for stage in ("intake", "reply"):
        calls = [x for c in items for x in c if x["stage"] == stage]
        if not calls:
            continue
        for scope, rs in (("all", calls), ("warm", [x for x in calls if ready(x)])):
            if not rs:
                continue
            def mid(fn):
                ns = [v for x in rs if (v := fn(x)) is not None]
                return round(median(ns), 2) if ns else None

            times = [x["userMs"] - x["resolveMs"] for x in rs if x["resolveMs"] is not None]
            builds = [x for x in rs if x["buildEndMs"] is not None and x["resolveMs"] is not None]
            duration = [x["buildEndMs"] - x["buildStartMs"] for x in builds]
            residual = [x["userMs"] - x["resolveMs"] - d for x, d in zip(builds, duration)]
            print(stage, scope, len(rs), "resolved", len(times),
                  "acquire..send / ack / resolve", *[mid(lambda x: x[k]) for k in ("toSendMs", "ackMs", "resolveMs")],
                  "wait p50/p90", median(times), p90(times), "build n/p50/outside", len(builds),
                  median(duration) if builds else None, median(residual) if builds else None,
                  "connections", sum(x["connections"] for x in rs))
            print("  generation / provider TTFT / first / end since acceptance",
                  *[mid(lambda x: x[k]) for k in ("generationMs", "providerFirstMs", "firstMs", "endMs")],
                  "read % / zeros", round(cache(rs), 2), sum(x["read"] == 0 for x in rs))


def report(pairs, detail=False, ci=False):
    for items in zip(*pairs):
        rows = [c[0] for c in items]
        calls = [x for c in items for x in c]
        body = [x["bodyMs"] for x in rows if x["bodyMs"] is not None]
        inputs = [sum(x["input"] for x in c) for c in items]
        missing = [sum(x["input"] - x["read"] for x in c) for c in items]
        print(rows[0]["arm"], "n / streamed / talk+correct", len(items), len(body),
              sum(x["route"] == "talk" and x["correct"] == 1 for x in rows),
              "p50 / p90 / read %", *[round(n, 2) for n in aggregate(items)],
              "<=2s", sum(t <= 2000 for t in body),
              "input p50/avg", median(inputs), round(mean(inputs), 1),
              "unread p50/avg", median(missing), round(mean(missing), 1),
              "zero / calls", sum(x["read"] == 0 for x in calls), len(calls))
        if detail:
            serial = [c for c in items if [x["stage"] for x in c] == ["intake", "reply"]
                      and c[0]["bodyMs"] is not None and c[0]["decisionMs"] is not None]
            print("  routes", Counter(r["route"] for r in rows),
                  "same slot / head / prepared", *[sum(bool(x[k]) for x in calls)
                                                  for k in ("sameSlot", "sameHead", "prepared")])
            if serial:
                print("  serial / decision p50 / decision <=2s / after decision p50", len(serial),
                      median(i["decisionMs"] for i, r in serial),
                      sum(i["decisionMs"] <= 2000 for i, r in serial),
                      median(i["bodyMs"] - i["decisionMs"] for i, r in serial))
            by_stage(items)
    if ci:
        print("B minus A, paired 95% intervals (p50 ms, p90 ms, read pp)", intervals(pairs))



def timing_diagnostics(pairs):
    def wait(x):
        return x["userMs"] - x["resolveMs"]

    def serial(items):
        return [x["stage"] for x in items] == ["intake", "reply"] and all(
            x[k] is not None for x in items for k in ("resolveMs", "userMs", "bodyMs", "providerFirstMs")
        )

    matching = [(a, b) for a, b in pairs if serial(a) and serial(b)]
    print("paired serial turns / same input totals at both stages", len(matching),
          sum(all(x["input"] == y["input"] for x, y in zip(a, b)) for a, b in matching))
    for index, stage in enumerate(("intake", "reply")):
        joint = [(a[index], b[index]) for a, b in matching if ready(a[index]) and ready(b[index])]
        if joint:
            print(stage, "warm in both versions, n / A / B / paired A minus B", len(joint),
                  median(wait(a) for a, b in joint), median(wait(b) for a, b in joint),
                  median(wait(a) - wait(b) for a, b in joint))

    print("B faster", sum(b[0]["bodyMs"] < a[0]["bodyMs"] for a, b in matching))
    for items in zip(*matching):
        calls = [x for c in items for x in c]
        stable = [x for x in calls if ready(x) and x["sameHead"] and x["sameSlot"]]
        warm = [x for x in calls if x["warmMs"] is not None]
        print(calls[0]["arm"], "same slot + head + warm / misses", len(stable),
              sum(x["read"] == 0 for x in stable), "warmups / nonzero warm reads", len(warm),
              sum(x["warmRead"] > 0 for x in warm if x["warmRead"] is not None))
        for stage in ("intake", "reply"):
            rs = [x for x in calls if x["stage"] == stage]
            for group in ([2], [3, 4, 5]):
                g = [x for x in rs if x["turn"] in group]
                print(stage, group, "read % / zero / token histogram", round(cache(g), 2),
                      sum(x["read"] == 0 for x in g), Counter(x["read"] for x in g))
            long = [x for x in rs if x["length"] == "long"]
            print(stage, "read exceeds entire short input / long", sum(
                x["read"] > max(y["input"] for y in rs if y["length"] == "short" and y["turn"] == x["turn"])
                for x in long), len(long))
            fully_ready = [x for x in rs if ready(x)]
            slow = [x for x in fully_ready if wait(x) > 1000]
            timed = [x for x in slow if x["buildEndMs"] is not None]
            if timed:
                print("  matched ready >1s: wait / share of wait in build / TCP / after TCP",
                      median(wait(x) for x in timed),
                      round(100 * sum(x["buildEndMs"] - x["buildStartMs"] for x in timed)
                            / sum(wait(x) for x in timed), 1),
                      median(x["connectedMs"] - x["connectMs"] for x in timed if x["connectedMs"] is not None),
                      median(x["buildEndMs"] - x["connectedMs"] for x in timed if x["connectedMs"] is not None))
            if slow:
                print("  ready >1s / matched spans / build / residual", len(slow), len(timed),
                      median(x["buildEndMs"] - x["buildStartMs"] for x in timed) if timed else None,
                      median(wait(x) - x["buildEndMs"] + x["buildStartMs"] for x in timed) if timed else None)
            network = [x for x in rs if all(x[k] is not None for k in
                       ("newConnectionMs", "connectMs", "connectedMs", "buildEndMs"))]
            if network:
                print("  n / resolve to new connection / TCP / connected to build end", len(network),
                      median(x["newConnectionMs"] - x["resolveMs"] for x in network),
                      median(x["connectedMs"] - x["connectMs"] for x in network),
                      median(x["buildEndMs"] - x["connectedMs"] for x in network))
        joint = [(i, r) for i, r in items if ready(i) and ready(r)]
        if joint:
            print("  both ready: n / intake slower / paired wait gap", len(joint),
                  sum(wait(i) > wait(r) for i, r in joint), median(wait(i) - wait(r) for i, r in joint))
        print("  median input / median output / nonzero reported reasoning tokens",
              median(x["input"] for x in calls), median(x["output"] for x in calls),
              sum(bool(x["reasoning"]) for x in calls))
        residual = [i["bodyMs"] - wait(i) - wait(r) for i, r in items]
        ttft = [i["providerFirstMs"] + r["providerFirstMs"] for i, r in items]
        print("  body less both waits / sum of two provider TTFTs / sum <=2s",
              median(residual), median(ttft), sum(t <= 2000 for t in ttft))


if __name__ == "__main__":
    cases = load()
    for name, turns in (("first", [1]), ("continued", [2, 3, 4, 5]), ("second", [2]), ("later", [3, 4, 5])):
        print("\n", name)
        report([g for g in cases if g[0][0]["turn"] in turns], name == "continued", name != "first")
    for field, target in (("length", "long"), ("length", "short"), ("order", 1), ("order", 2), ("pair", "2-8")):
        print("\n", field, target)
        report([g for g in cases if g[0][0]["turn"] > 1 and
                (g[0][0][field] == target if field != "pair" else g[0][0]["pair"] > 1)])
    timing_diagnostics([g for g in cases if g[0][0]["turn"] > 1])

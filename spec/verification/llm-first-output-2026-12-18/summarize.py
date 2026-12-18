"""Recompute the two-stage comparison from anonymous counters (Python 3.9+)."""
from collections import Counter, defaultdict
import csv
from math import ceil
from pathlib import Path
from random import Random
from statistics import median, mean

from match_events import match

ROOT = Path(__file__).resolve().parent
STEPS = ("intake", "reply")
ARMS = ("W", "C")


def load(filename):
    def parse(x):
        if not x:
            return None
        try:
            return float(x) if "." in x else int(x)
        except ValueError:
            return x
    with (ROOT / filename).open(encoding="utf8", newline="") as f:
        return [{k: parse(v) for k, v in row.items()} for row in csv.DictReader(f)]


def p90(seq):
    return sorted(seq)[ceil(0.9 * len(seq)) - 1]


def dist(values):
    x = list(values)
    return (round(median(x), 2), round(p90(x), 2)) if x else (None, None)


def rate(calls):
    return 100 * sum(x["read"] for x in calls) / sum(x["input"] for x in calls)


def verify(rows):
    inputs = load("inputs.csv")
    assert len(inputs) == 60
    for w, c in zip(inputs[::2], inputs[1::2]):
        assert w["arm"] == "W" and c["arm"] == "C"
        for k in ("case", "turn", "replyBytes", "replyEst", "replyPrefixBytes"):
            assert w[k] == c[k]
        assert c["intakeEst"] <= w["intakeEst"] and c["intakeBytes"] <= w["intakeBytes"]
        assert (c["adjustedPrefixBytes"] or 0) >= (w["adjustedPrefixBytes"] or 0)
    sessions = load("sessions.csv")
    requests = load("requests.csv")
    windows = load("windows.csv")
    assert len(sessions) * 10 == len(rows)
    assert {s["trial"] for s in sessions} == {a["trial"] for a in rows}
    assert all(a["sampled"] == a["output"] and a["calls"] == 1 for a in rows)
    assert len({s["trial"] for s in sessions}) == len(sessions)
    for s in sessions:
        def same(data):
            return [a for a in data if a["trial"] == s["trial"]]
        req = same(requests)
        assert len(req) == s["totalRequests"]
        assert [q["index"] for q in req] == list(range(len(req)))
        assert sum(q["end"] is None for q in req) == s["unmatchedEnd"]
        assert sum(q["step"] == "other" and q["itemMs"] is not None for q in req) == s["otherCalls"]
        matches = match(req, same(windows))
        for x in same(rows):
            q = req[x["index"]]
            assert (x["turn"], x["step"], x["itemMs"]) == (q["turn"], q["step"], q["itemMs"])
            assert x["completedMs"] == q["end"] - q["start"]
            assert 0 <= x["read"] <= x["input"] and x["passed"] == 1 and x["route"] == "talk"
            expected = tuple(x[k] for k in ("limitsMs", "createdMs", "addedMs", "residualMs"))
            assert expected == matches.get(q["index"], (None,) * 4)
            if x["limitsMs"] is not None:
                assert sum(expected) == x["itemMs"]
    units = defaultdict(list)
    for x in rows:
        units[x["pair"], x["turn"], x["version"]].append(x)
    pairs = []
    ids = sorted({x["pair"] for x in rows})
    for i in ids:
        for t in range(1, 6):
            w, c = (units[i, t, v] for v in ARMS)
            assert w[0]["size"] == ("short" if i % 2 else "long")
            assert w[0]["gap"] == (3 if i in (3, 4, 7, 8) else 0)
            assert w[0]["size"] == c[0]["size"] and w[0]["gap"] == c[0]["gap"]
            assert w[0]["order"] + c[0]["order"] == 3
            for a, b in (w, c):
                assert (a["step"], b["step"]) == STEPS and a["bodyMs"] == b["bodyMs"]
                assert a["decisionMs"] <= b["sendMs"] <= b["bodyMs"]
            pairs.append((w, c))
    assert 4 * len(pairs) == len(rows)
    return pairs


def measures(turns):
    times = [a["bodyMs"] for a, _ in turns]
    return median(times), p90(times), rate([x for group in turns for x in group])


def intervals(pairs):
    rng = Random(20261218)
    by_pair = defaultdict(list)
    for item in pairs:
        by_pair[item[0][0]["pair"]].append(item)
    blocks = list(by_pair.values())
    diffs = []
    for _ in range(10000):
        sample = [p for block in rng.choices(blocks, k=len(blocks)) for p in block]
        w, c = (measures(arm) for arm in zip(*sample))
        diffs.append([y - x for x, y in zip(w, c)])
    return [(round(sorted(z)[249], 2), round(sorted(z)[9749], 2)) for z in zip(*diffs)]


def compare(name, pairs, ci=False):
    print(name, len(pairs), "faster C", sum(c[0]["bodyMs"] < w[0]["bodyMs"] for w, c in pairs))
    for arm, group in zip(ARMS, zip(*pairs)):
        calls = [x for g in group for x in g]
        print(arm, [round(v, 2) for v in measures(group)], "within 2s",
              sum(a["bodyMs"] <= 2000 for a, _ in group), "zero calls/turns",
              sum(not x["read"] for x in calls), sum(any(not x["read"] for x in g) for g in group),
              "input/read", sum(x["input"] for x in calls), sum(x["read"] for x in calls),
              "median unread", median(sum(x["input"]-x["read"] for x in g) for g in group))
        for step in zip(*group):
            print(" ", step[0]["step"], "read", round(rate(step), 2), Counter(a["read"] for a in step),
                  "text ms", dist(a["textMs"] for a in step))
    if ci:
        print("paired intervals C-W", intervals(pairs))


def timing(group):
    version = group[0][0]["version"]
    total = [a["textMs"] + b["textMs"] for a, b in group]
    times = [a["bodyMs"] for a, _ in group]
    rest = [t - u for t, u in zip(times, total)]
    print(version, "total initial text", dist(total), "fraction", round(100 * sum(total)/sum(times), 2),
          "over 2s", sum(t > 2000 for t in total), "remaining", dist(rest), "budget per stage",
          median((2000 - t)/2 for t in rest), "best", min(times))
    print("engine vs usage", Counter(x["engineInput"] - x["input"] for g in group for x in g))
    print("setup and delivery", dist(a["sendMs"]+a["toRequestMs"] for a, b in group),
          dist(b["sendMs"]+b["toRequestMs"]-a["decisionMs"] for a, b in group))
    print("decision", dist(a["decisionMs"] for a, _ in group),
          "already late", sum(a["decisionMs"] > 2000 for a, _ in group),
          "both under 2s, total late", sum(a["decisionMs"] <= 2000 < a["bodyMs"] for a, _ in group))
    calls = [r for g in group for r in g]
    print("modes", Counter(a["mode"] for a in calls),
          "count", {k:sum(a[k] or 0 for a in calls) for k in
          ("prepared", "reused", "sameSlot", "sameHeader", "continued", "warmInput", "toolPauseMs", "reasoning")},
          "same parts", sum(a["prevParts"] == a["sameParts"] for a in calls),
          "warm by send", sum(a["warmDoneMs"] is not None and a["warmDoneMs"] <= 0 for a in calls))
    high = [g for g in group if rate(g) >= 85]
    print(">=85%", len(high), dist(a["bodyMs"] for a, _ in high))
    for step in zip(*group):
        print(step[0]["step"], "input/read", sum(a["input"] for a in step), sum(a["read"] for a in step))
        print({k:dist(a[k] for a in step if a[k] is not None)
               for k in ("toRequestMs", "flushMs", "itemMs", "textMs", "completedMs",
                         "preInferenceMs", "serverMs", "validationMs")})
        print("item to text", dist(a["textMs"]-a["itemMs"] for a in step), "text to delivery",
              dist((a["decisionMs"] or a["bodyMs"])-a["sendMs"]-a["toRequestMs"]-a["textMs"] for a in step))
        for key in ("size", "activeOther"):
            for value in sorted({a[key] for a in step}):
                sel = [a for a in step if a[key] == value]
                print(key, value, len(sel), "text", dist(a["textMs"] for a in sel),
                      "zero", sum(not a["read"] for a in sel))
        for label, subset in [("all",step), ("shorter", [a for a in step if a["textMs"] < 1500]),
                              ("longer", [a for a in step if a["textMs"] >= 1500]),
                              ("zero", [a for a in step if not a["read"]]),
                              ("hit", [a for a in step if a["read"]])]:
            ok = [a for a in subset if a["limitsMs"] is not None]
            if not ok:
                continue
            fields = ("limitsMs", "createdMs", "addedMs", "residualMs", "itemMs", "textMs")
            print("to created", dist(x["limitsMs"] + x["createdMs"] for x in ok))
            print(label, len(ok), "/", len(subset), "matched median/p90",
                  [dist(a[k] for a in ok) for k in fields], "mean",
                  [round(mean(a[k] for a in ok), 2) for k in fields],
                  "text all", dist(a["textMs"] for a in subset),
                  "pre/server", dist(a["preInferenceMs"] for a in subset),
                  dist(a["serverMs"] for a in subset))


def sensitivity(rows):
    requests, windows = load("requests.csv"), load("windows.csv")
    for tolerance in (6, 12, 20):
        samples = defaultdict(list)
        for label in sorted({a["trial"] for a in rows}):
            req = [q for q in requests if q["trial"] == label]
            obs = [q for q in windows if q["trial"] == label]
            for i, durations in match(req, obs, tolerance).items():
                x = req[i]
                if x["step"] in STEPS and x["turn"] > 1:
                    samples[label[-1], x["step"]].append(durations)
        for key, values in sorted(samples.items()):
            print("tolerance", tolerance, key, len(values), [median(col) for col in zip(*values)])


def prior():
    data = load("../llm-prewarm-2026-12-18/attempts.csv")
    rows = [a for a in data if a["version"] == "W" and a["turn"] > 1]
    assert len(rows) == 64
    print("prior W total initial text", dist(a["textMs"] + b["textMs"] for a,b in zip(rows[::2],rows[1::2])))
    for stage in STEPS:
        group = [a for a in rows if a["step"] == stage]
        print("prior", stage, "ms", {k:dist(a[k] for a in group) for k in ("itemMs", "textMs", "toRequestMs")},
              "to delivery", dist((a["decisionMs"] or a["bodyMs"])-a["sendMs"]-a["toRequestMs"]-a["textMs"]
                                  for a in group))


def attribution(pairs):
    # Isolate the denominator change using the same token count read on both sides.
    w, c = [[x for group in g for x in group] for g in zip(*pairs)]
    common = 100 * sum(x["read"] for x in w) / sum(x["input"] for x in c)
    print("rate change (pp) from input, then read", round(common-rate(w), 3), round(rate(c)-common, 3))
    for index, step in enumerate(STEPS):
        print(step, "input difference", Counter(c[index]["input"]-w[index]["input"] for w, c in pairs),
              "read difference", Counter(c[index]["read"]-w[index]["read"] for w, c in pairs))
    for arm, group in zip(ARMS, zip(*pairs)):
        print(arm, "zero read with warmup complete by send",
              sum(x["read"] == 0 and x["warmDoneMs"] is not None and x["warmDoneMs"] <= 0
                  for turn in group for x in turn))
        for stage in zip(*group):
            slow = max(stage, key=lambda x:x["textMs"])
            print(arm, slow["step"], "slowest", slow["trial"], slow["turn"], slow["textMs"])
        same = [g for g in group if g[0]["addedMs"] is not None and g[1]["addedMs"] is not None]
        print(arm, "polls total", [(k, dist(a[k] + b[k] for a, b in same))
                                  for k in ("limitsMs", "createdMs", "addedMs")])
        print(arm, "both matched", len(same), "counterfactual with no added wait",
              dist(a["bodyMs"] - a["addedMs"] - b["addedMs"] for a,b in same),
              "still late", sum(a["bodyMs"] - a["addedMs"] - b["addedMs"] > 2000 for a,b in same))


if __name__ == "__main__":
    rows = load("attempts.csv")
    all_pairs = verify(rows)
    assert len(all_pairs) == 40
    compare("initial", all_pairs[::5])
    repeat = [p for p in all_pairs if p[0][0]["turn"] > 1]
    compare("second", repeat[::4], True)
    compare("later", [p for p in repeat if p[0][0]["turn"] >= 3], True)
    compare("repeat", repeat, True)
    # Descriptive sensitivity check. All pairs remain in the primary comparison above.
    compare("without pairs with SDK-to-request > 400 ms",
            [p for p in repeat if max(x["toRequestMs"] for g in p for x in g) <= 400])
    print("late sends", [(x["trial"], x["turn"], x["step"], x["userMs"], x["toRequestMs"],
                          x["connectMs"], x["resolveMs"], x["warmDoneMs"]) for x in rows
                         if x["turn"] > 1 and x["toRequestMs"] > 400])
    for k in ("size", "order", "gap"):
        for value in sorted({w[0][k] for w, c in repeat}):
            compare(f"{k}={value}", [p for p in repeat if p[0][0][k] == value])
    prior()
    sensitivity(rows)
    attribution(repeat)
    for group in zip(*repeat):
        timing(group)

"""Offline stage 0. Use only recorded counters, never send model input."""

import csv
import math
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median

BASE = Path(__file__).resolve().parent
SOURCE = BASE.parent / "llm-message-frames-2026-12-18" / "attempts.csv"


def trace():
    pairs = defaultdict(dict)
    with SOURCE.open(encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["arm"] != "J" or not 2 <= int(r["turn"]) <= 5:
                continue
            key = (r["block"], int(r["group"]), int(r["turn"]))
            assert r["stage"] not in pairs[key]
            pairs[key][r["stage"]] = r
    assert len(pairs) == 40
    for (block, group, turn), pair in sorted(pairs.items()):
        assert set(pair) == {"intake", "reply"}
        i, r = pair["intake"], pair["reply"]
        assert i["bodyMs"] == r["bodyMs"] and i["length"] == r["length"]
        a, b, body = int(i["sdkSendMs"]), int(r["sdkSendMs"]), int(r["bodyMs"])
        assert 0 <= a <= b <= body
        # B includes the gap between intake completion and sending the reply.
        prepared = i["prepared"] == r["prepared"] == "1"
        start = min(b, max(a, b + int(r["warmMs"]))) if prepared else b
        row = dict(block=block, group=group, turn=turn, length=i["length"], bothPrepared=int(prepared),
                   bothWarmBeforeSend=int(max(int(i["warmMs"]), int(r["warmMs"])) < 0),
                   bodyMs=body, intakeFirstMs=a + int(i["firstOutputMs"]), replySendMs=b,
                   readyMs=max(b, start + body - b), idealMs=max(b, a + body - b))
        for tag, call in [("i", i), ("r", r)]:
            resolve, user, gen, first = (int(call[k + "Ms"]) for k in ("resolve", "user", "generation", "firstOutput"))
            assert 0 <= resolve <= user <= gen <= first
            row.update({tag + "Resolve": resolve, tag + "ResolveToUser": user - resolve,
                        tag + "UserToGen": gen - user, tag + "Gen": gen, tag + "GenToFirst": first - gen})
        row["pairedGap"] = row["iResolveToUser"] - row["rResolveToUser"]
        yield row


def percentile90(xs):
    return sorted(xs)[math.ceil(len(xs) * .90) - 1]


def limits(rows):
    times = [r["bodyMs"] for r in rows]
    return min(3500, .60 * median(times)), min(6000, .70 * percentile90(times))


def summary(label, rows):
    p50, p90 = limits(rows)
    print(label, len(rows), "limits", round(p50, 2), round(p90, 2), file=sys.stderr)
    result = []
    for key in ("bodyMs", "readyMs", "idealMs"):
        v = [r[key] for r in rows]
        ok = median(v) <= p50 and percentile90(v) <= p90
        print(key, median(v), percentile90(v), "within 2s", sum(x <= 2000 for x in v),
              "pass" if ok else "fail", file=sys.stderr)
        if key != "bodyMs":
            result.append(ok)
    return all(result)


def main():
    rows = list(trace())
    for block, size in (("inline", 24), ("neutral", 16)):
        batch = [r for r in rows if r["block"] == block]
        assert len(batch) == size
        summary(block, batch)
        for label, subset in [("2", [r for r in batch if r["turn"] == 2]),
                              ("3+", [r for r in batch if r["turn"] > 2])]:
            ok = summary(block + "/" + label, subset)
            p50, p90 = limits(subset)
            for r in subset:
                # These deltas are diagnostics. The criteria refer to group statistics.
                for col in ("ready", "ideal"):
                    for target, limit in (("P50", p50), ("P90", p90), ("2s", 2000)):
                        r[col + "Minus" + target] = round(r[col + "Ms"] - limit, 2)
                r["groupPass"] = int(ok)
        for label, group in [("all", batch), ("both prepared", [r for r in batch if r["bothPrepared"]]),
                             ("both warm", [r for r in batch if r["bothWarmBeforeSend"] and r["bothPrepared"]])]:
            print(block, label, len(group), file=sys.stderr)
            for tag in ("i", "r"):
                print(tag, *(median(r[tag + k] for r in group) for k in
                             ("Resolve", "ResolveToUser", "UserToGen", "Gen", "GenToFirst")), file=sys.stderr)
            print("paired gap", median(r["pairedGap"] for r in group),
                  "positive", sum(r["pairedGap"] > 0 for r in group), file=sys.stderr)
        for key in ("intakeFirstMs", "replySendMs"):
            print(key, median(r[key] for r in batch), "within 2s", sum(r[key] <= 2000 for r in batch), file=sys.stderr)
    w = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)


if __name__ == "__main__":
    main()

"""Validate the matched fixed inputs and compare totals with their own serial baseline."""

import csv
from collections import Counter, defaultdict
from pathlib import Path

data = defaultdict(dict)
with Path(__file__).with_name("inputs.csv").open(encoding="utf-8", newline="") as f:
    for row in csv.DictReader(f):
        key = (row["case"], int(row["turn"]))
        assert row["arm"] not in data[key]
        data[key][row["arm"]] = row

assert len(data) == 30
by_case = defaultdict(Counter)
diffs = Counter()
for (case, turn), arms in data.items():
    assert set(arms) == {"J", "labels", "notes"}
    base = arms["J"]
    running = by_case[case]
    running["turns"] += 1
    if turn > 1:
        diffs[base["firstDiff"]] += 1
    for arm, sample in arms.items():
        for k in ("launchers", "notes", "replyBytes", "replyEst", "replyPrefixBytes"):
            assert sample[k] == base[k]
        size = int(sample["intakeBytes"]) + int(sample["replyBytes"])
        est = int(sample["intakeEst"]) + int(sample["replyEst"])
        running[arm + "Full"] += size
        if turn == 1:
            continue
        running[arm] += size
        running[arm + "Est"] += est
        running[arm + "Prefix"] += int(sample["adjustedPrefixBytes"]) - int(base["prefixBytes"])
        running[arm + "Shorter"] += int(sample["adjustedPrefixBytes"]) < int(base["prefixBytes"])

print("First differing section", dict(diffs))
print("case,arm,J_bytes,delta_bytes,J_est,delta_est,prefix_delta_sum,shorter_prefix,delta_with_first")
for arm in ("labels", "notes"):
    regressed = improved = False
    for case, totals in by_case.items():
        assert totals["turns"] == 5
        diff = totals[arm] - totals["J"]
        est = totals[arm + "Est"] - totals["JEst"]
        full = totals[arm + "Full"] - totals["JFull"]
        shorter = totals[arm + "Shorter"]
        prefix = totals[arm + "Prefix"]
        print(case, arm, totals["J"], diff, totals["JEst"], est, prefix, shorter, full, sep=",")
        regressed |= max(diff, est, full) > 0 or shorter > 0
        improved |= diff < 0 or prefix > 0
    print(arm, "advance" if improved and not regressed else "hold")

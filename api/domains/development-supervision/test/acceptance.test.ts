import { expect, test } from "bun:test";
import {
	check as regression,
	fixture,
	plan,
	proposal,
	verify,
} from "./fixture";

const edit = proposal("edit", "時刻境界の実装", {
	assignee: "claude",
	instruction: "Fix the boundary.",
	acceptance: ["Include the last instant."],
	checks: [],
});
const review = proposal("read", "境界のレビュー", {
	assignee: "codex",
	dependencies: [0],
	readablePaths: ["code.ts"],
});
const fix = { kind: "edit", label: "終端時刻を含める", assignee: "claude" };
const check = { kind: "check", label: "回帰試験を実行", assignee: null };
const read = {
	kind: "read",
	label: "変更後の境界をレビュー",
	assignee: "codex",
};
const repairQuote = "correct findings and repeat the review";
const issue = "終端ちょうどの入力が除外される";
const proof = (
	executionId: string,
	kind: "edit" | "read",
	inputDigest: string,
	path = "code.ts",
) => ({
	ref: executionId,
	executionId,
	kind,
	inputDigest,
	path,
	targetRevision: "base",
	text: "Observed.",
});

test("a required regression omitted by the planner stays open even when the edit alone would pass", async () => {
	let plans = 0;
	const f = await fixture((data) => {
		if ("amendments" in data)
			return { mode: "edit", requirements: [fix, check], repairQuote: null };
		if ("researchRemaining" in data) {
			plans++;
			return plan([edit]);
		}
		throw new Error("no unchecked execution");
	});
	try {
		await f.waitFor(() => f.view().result !== null);
		expect(plans).toBe(2);
		expect(f.children.size).toBe(0);
		expect(f.view().status).toBe("partial");
		expect(f.view().result?.missing).toContain(check.label);
		expect(f.view().result?.summary).toContain(check.label);
	} finally {
		await f.close();
	}
});

test("a claimed edit must cite the accepted receipt", async () => {
	const f = await fixture((data) => {
		if ("amendments" in data)
			return { mode: "edit", requirements: [fix], repairQuote: null };
		if ("researchRemaining" in data) return plan([edit]);
		if ("audit" in data)
			return {
				matches: [{ condition: 0, task: 0, ref: "unrelated" }],
				remaining: [],
				repair: null,
			};
		return {
			action: "accept",
			reason: "Edited",
			refs: [(data.child as { executionId: string }).executionId],
		};
	}, "Please fix the source.");
	try {
		await f.waitFor(() => f.children.size === 1);
		const child = [...f.children.values()][0]!;
		f.workspaceChanged("v2");
		f.complete(child, [proof(child.executionId!, "edit", "v2")]);
		await f.waitFor(() => !!f.view().result);
		expect(f.view().status).toBe("partial");
		expect(f.view().result?.missing).toContain(fix.label);
	} finally {
		await f.close();
	}
});

test("a late finding survives the conversation report limit", async () => {
	const tasks = Array.from({ length: 4 }, (_, i) =>
		proposal("read", "Review-" + i, {
			assignee: "codex",
			dependencies: i ? [i - 1] : [],
			readablePaths: ["input.ts"],
		}),
	);
	const f = await fixture((d) => {
		if ("amendments" in d)
			return { mode: "read", requirements: [read], repairQuote: null };
		if ("researchRemaining" in d) return plan(tasks);
		if ("audit" in d) return { matches: [], remaining: [issue], repair: null };
		return (d.task as typeof edit).title === "Review-3"
			? { action: "finish", status: "partial", reason: issue }
			: {
					action: "accept",
					reason: "x".repeat(500),
					refs: [(d.child as { executionId: string }).executionId],
				};
	}, "Review the source.");
	try {
		for (let i = 0; i < 4; i++) {
			await f.waitFor(() => f.children.size === i + 1);
			const child = [...f.children.values()][i]!;
			f.complete(child, [
				proof(child.executionId!, "read", "input-before", "input.ts"),
			]);
			child.view.result!.summary = "y".repeat(230);
		}
		await f.waitFor(() => !!f.view().result);
		const r = f.view().result!;
		expect(r.status).toBe("partial");
		expect(r.missing).toContain(issue);
		expect(r.completionMessage).toContain(issue);
		expect(r.completionMessage!.length).toBeLessThanOrEqual(2000);
	} finally {
		await f.close();
	}
});

for (const invalid of [false, true]) {
	test(
		"the prior reading and its verification need their own receipts after restart, invalid citation: " +
			invalid,
		async () => {
			const f = await fixture((d) => {
				if ("amendments" in d)
					return {
						mode: "verify",
						requirements: [{ ...read, assignee: null }, check],
						repairQuote: null,
					};
				if ("researchRemaining" in d)
					return plan([proposal("read", "Review", { verification: verify })]);
				if ("audit" in d)
					return {
						matches: [
							{ condition: 0, task: 0, ref: "reading" },
							{ condition: 1, task: 0, ref: invalid ? "reading" : "checked" },
						],
						remaining: [],
						repair: null,
					};
				return (d.task as typeof edit).mode === "read"
					? { action: "verify", reason: "Run the check.", refs: ["reading"] }
					: { action: "accept", reason: "Passed", refs: ["checked"] };
			});
			try {
				await f.waitFor(() => f.children.size === 1);
				const reader = [...f.children.values()][0]!;
				f.complete(reader, [
					{
						...proof(reader.executionId!, "read", "input-before", "input.ts"),
						ref: "reading",
					},
				]);
				await f.waitFor(() => f.children.size === 2);
				await f.restart();
				const verifier = [...f.children.values()][1]!;
				f.complete(verifier, [
					{
						ref: "checked",
						executionId: verifier.executionId!,
						kind: "check",
						check: regression,
						passed: true,
						targetRevision: "base",
						inputDigest: "input-before",
						text: "Passed.",
					},
				]);
				await f.waitFor(() => !!f.view().result);
				expect(f.view().result?.status).toBe(invalid ? "partial" : "completed");
				expect(f.view().result?.missing).toEqual(invalid ? [check.label] : []);
				expect(f.view().result?.refs).toContain("reading");
			} finally {
				await f.close();
			}
		},
	);
}

for (const permission of ["none", "invented", "repair", "stale", "repeat"]) {
	test(
		"review sends the original edit back within its authority and repeats the review: " +
			permission,
		async () => {
			const allow = permission !== "none";
			const original =
				"Please fix the source and review it" +
				(allow && permission !== "invented" ? ", " + repairQuote : "") +
				".";
			let n = 0;
			const f = await fixture((d) => {
				if ("amendments" in d)
					return {
						mode: "edit",
						requirements: [fix, read],
						repairQuote: allow ? repairQuote : null,
					};
				if ("researchRemaining" in d) return plan([edit, review]);
				if ("audit" in d) {
					const children = [...f.children.values()];
					const last = children.at(-1)!;
					if (permission === "stale") f.workspaceChanged("manual");
					return n === 1 || permission === "repeat"
						? {
								matches: [],
								remaining: [issue],
								repair: { edit: 0, finding: 1, ref: last.executionId },
							}
						: {
								matches: [
									{ condition: 0, task: 0, ref: children.at(-2)!.executionId },
									{ condition: 1, task: 1, ref: last.executionId },
								],
								remaining: [],
								repair: null,
							};
				}
				if (
					(d.task as typeof edit).mode === "read" &&
					(++n === 1 || permission === "repeat")
				)
					return { action: "finish", reason: issue, status: "partial" };
				return {
					action: "accept",
					reason: "Done.",
					refs: [(d.child as { executionId: string }).executionId],
				};
			}, original);
			try {
				const rounds =
					permission === "repair" || permission === "repeat" ? 2 : 1;
				for (let i = 0; i < rounds; i++) {
					await f.waitFor(() => f.children.size === 2 * i + 1);
					const author = [...f.children.values()].at(-1)!;
					if (i) {
						expect(author.start.request).toContain(issue);
						expect(f.grant(author, "continue")?.scope.writablePaths).toEqual([
							"code.ts",
						]);
					}
					const version = "edit-" + i;
					f.workspaceChanged(version);
					f.complete(author, [proof(author.executionId!, "edit", version)]);
					await f.waitFor(() => f.children.size === 2 * i + 2);
					const reviewer = [...f.children.values()].at(-1)!;
					expect(f.grant(reviewer, "continue")?.kind).toBe("codex");
					f.complete(reviewer, [proof(reviewer.executionId!, "read", version)]);
				}
				await f.waitFor(() => !!f.view().result);
				expect(f.children.size).toBe(rounds * 2);
				expect(f.view().status).toBe(
					permission === "repair" ? "completed" : "partial",
				);
				if (permission === "repair") {
					expect(f.view().result!.missing).toEqual([]);
					expect(f.view().result!.summary).toContain("自動テスト未実行");
				} else expect(f.view().result!.missing).toContain(issue);
				expect([...f.notices.values()].filter((x) => x.result)).toHaveLength(1);
			} finally {
				await f.close();
			}
		},
	);
}

for (const timing of ["before", "after"]) {
	test(
		"only a failed check after the final edit can authorize a return, failure " +
			timing,
		async () => {
			const human = { kind: "human", assignee: null, label: "実画面の見た目" };
			const f = await fixture(
				(d) => {
					if ("amendments" in d)
						return {
							mode: "edit",
							requirements: [fix, check, human],
							repairQuote,
						};
					if ("researchRemaining" in d)
						return plan([proposal("edit", "Boundary", { assignee: "claude" })]);
					const initial = f.children.size === 1;
					if ("audit" in d)
						return initial
							? {
									matches: [],
									remaining: [issue],
									repair: { edit: 0, finding: 0, ref: "failed" },
								}
							: {
									matches: [
										{ condition: 0, task: 0, ref: "edit" },
										{ condition: 1, task: 0, ref: "passed" },
										{ condition: 2, task: 0, ref: "passed" },
									],
									remaining: [],
									repair: null,
								};
					return initial
						? { action: "replan", reason: issue, refs: ["failed"] }
						: {
								action: "accept",
								reason: "Corrected.",
								refs: ["edit", "passed"],
							};
				},
				"Please fix the source, run the regression check, " +
					repairQuote +
					". I will approve the appearance.",
			);
			try {
				for (let i = 0; i < (timing === "after" ? 2 : 1); i++) {
					await f.waitFor(() => f.children.size === i + 1);
					const child = [...f.children.values()].at(-1)!;
					const executionId = child.executionId!,
						inputDigest = "input-" + i;
					f.workspaceChanged(inputDigest);
					const change = {
						...proof(executionId, "edit", inputDigest),
						ref: "edit",
					};
					const result = {
						kind: "check" as const,
						check: regression,
						ref: i ? "passed" : "failed",
						passed: i > 0,
						executionId,
						inputDigest,
						targetRevision: "base",
						text: "Boundary",
					};
					f.complete(
						child,
						timing === "before" ? [result, change] : [change, result],
					);
				}
				await f.waitFor(() => !!f.view().result);
				expect(f.view().status).toBe("partial");
				expect(f.children.size).toBe(timing === "before" ? 1 : 2);
				const result = f.view().result!;
				expect(result.missing).toContain("本人の確認待ち · " + human.label);
				if (timing === "after") {
					expect(result.fulfilled).toEqual([fix.label, check.label]);
					expect(result.developmentSource?.supervision?.checks[0]?.status).toBe(
						"passed",
					);
				} else expect(result.missing).toContain(issue);
			} finally {
				await f.close();
			}
		},
	);
}

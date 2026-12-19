import { expect, test } from "bun:test";
import type { SupervisionChildEvidence } from "../contracts";
import { fixture, plan, proposal } from "./fixture";

const edit = proposal("edit", "Claude implementation", {
	assignee: "claude",
	checks: [],
});
const review = proposal("read", "Codex review", {
	assignee: "codex",
	workspaceRef: "test",
	readablePaths: ["code.ts"],
	dependencies: [0],
});
const other = proposal("edit", "Independent Codex implementation", {
	assignee: "codex",
	workspaceRef: "paired",
	checks: [],
});

function decision(planned: ReturnType<typeof plan>) {
	return (data: Record<string, unknown>) => {
		if ("amendments" in data) return { mode: "edit" };
		if ("researchRemaining" in data) return planned;
		const child = data.child as { evidence: SupervisionChildEvidence[] };
		return child.evidence.length
			? {
					action: "accept",
					reason: "The current evidence meets the conditions.",
					refs: child.evidence.map(({ ref }) => ref),
				}
			: {
					action: "finish",
					status: "failed",
					reason: "The implementation failed.",
				};
	};
}

function evidence(
	executionId: string,
	kind: "edit" | "read",
	inputDigest: string,
) {
	return [
		{
			ref: executionId,
			kind,
			path: "code.ts",
			executionId,
			inputDigest,
			targetRevision: "base",
			text: "Current source.",
		},
	];
}

test("a released edit is reviewed by the assigned second CLI and stale review cannot support completion", async () => {
	const f = await fixture(decision(plan([edit, review, other])));
	try {
		await f.waitFor(() => f.children.size === 2);
		const first = [...f.children.values()].find(
			({ workspaceRef }) => workspaceRef === "test",
		)!;
		const independent = [...f.children.values()].find(
			({ workspaceRef }) => workspaceRef === "paired",
		)!;
		expect(f.grant(first, "continue")?.kind).toBe("claude");
		expect(first.start.request).toStartWith(
			"この実行が担当するのは下記の作業範囲だけです。",
		);
		expect(f.grant(independent, "continue")?.kind).toBe("codex");
		expect(f.progress().tasks[1]).toMatchObject({
			state: "waiting",
			dependsOn: [f.progress().tasks[0]!.taskId],
		});
		f.workspaceChanged("after");
		f.complete(first, evidence(first.executionId!, "edit", "after"));
		first.releaseConfirmed = false;
		await f.waitFor(
			() => f.progress().tasks[0]?.reason.includes("解放") === true,
		);
		expect(f.children.size).toBe(2);
		first.releaseConfirmed = true;
		await f.waitFor(() => f.children.size === 3);
		const reviewer = [...f.children.values()].at(-1)!;
		expect(f.grant(reviewer, "continue")).toMatchObject({
			kind: "codex",
			scope: { mode: "read", baselineInputDigest: "after", writablePaths: [] },
		});
		f.complete(reviewer, evidence(reviewer.executionId!, "read", "after"));
		await f.waitFor(() => f.progress().tasks[1]?.state === "finished");
		await f.restart();
		f.readInputChanged("manual edit during integration");
		f.complete(independent, [], "failed");
		await f.waitFor(() => f.view().result !== null);
		expect(f.view().status).toBe("partial");
		expect(f.progress().tasks[1]?.reason).toContain("再照合");
		expect(f.view().result?.summary).toContain("自動テスト未実行");
		expect(f.view().result?.summary).toContain("統合版の検証は未実施");
		expect(
			[...f.notices.values()].filter(({ result }) => result !== null),
		).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("a failed child settles only its dependents and a parent cancel waits for all releases", async () => {
	const f = await fixture(
		decision(
			plan([
				edit,
				review,
				other,
				{
					...other,
					title: "Second independent task",
					readablePaths: ["second.ts"],
					mode: "read",
					checks: [],
					writablePaths: [],
				},
			]),
		),
	);
	try {
		await f.waitFor(() => f.children.size === 3);
		const [first, ...independent] = [...f.children.values()];
		f.complete(first!, [], "failed");
		await f.waitFor(() => f.progress().tasks[1]?.state === "finished");
		expect(f.progress().tasks[1]?.reason).toContain("先行タスク");
		expect(independent.every(({ stopped }) => !stopped)).toBe(true);
		await f.control("cancel", {}, "Cancel all work.");
		await f.waitFor(() => independent.every(({ stopped }) => stopped));
		f.complete(independent[0]!, [], "cancelled");
		expect(f.view().result).toBeNull();
		f.complete(independent[1]!, [], "cancelled");
		await f.waitFor(() => f.view().status === "cancelled");
		expect(f.children.size).toBe(3);
	} finally {
		await f.close();
	}
});

test("the supervisor refuses overlapping assigned edits before issuing either grant", async () => {
	const f = await fixture(
		decision(plan([edit, { ...edit, assignee: "codex" }])),
	);
	try {
		await f.waitFor(() => f.progress().reason.includes("重複"));
		expect(f.children.size).toBe(0);
	} finally {
		await f.close();
	}
});

test("the planner can correct an inexact authority quote without dispatching an unapproved task", async () => {
	let repaired = false;
	const f = await fixture((data) => {
		if ("amendments" in data) return { mode: "edit" };
		if ("researchRemaining" in data) {
			repaired = data.planFeedback != null;
			return plan(
				repaired ? [edit] : [{ ...edit, authorityQuote: "not present" }],
			);
		}
		return decision(plan([edit]))(data);
	});
	try {
		await f.waitFor(() => f.children.size === 1);
		expect(repaired).toBe(true);
		const child = [...f.children.values()][0]!;
		f.workspaceChanged("finished");
		f.complete(child, evidence(child.executionId!, "edit", "finished"));
		await f.waitFor(() => f.view().status === "completed");
		expect(f.view().result?.completionMessage).toContain("自動テスト未実行");
	} finally {
		await f.close();
	}
});

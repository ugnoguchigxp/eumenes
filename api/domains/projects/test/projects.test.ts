import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjects, migrations } from "..";
import { openStore } from "../../../infrastructure/sqlite";
import type { ApprovalInput, ProjectPlan } from "../contracts";

const owner = "owner";
const now = 1_800_000_000_000;
const plan: ProjectPlan = {
	design: "設計",
	plan: "変更手順",
	conditions: [{ id: "C1", text: "境界を確認する" }],
	tasks: [
		{
			id: "T1",
			label: "日付検索",
			assignee: "claude-code",
			workspaceRef: "test",
			mode: "edit",
			after: [],
			conditions: ["C1"],
			readablePaths: ["search.ts"],
			writablePaths: ["search.ts"],
		},
	],
	delegations: [
		{
			id: "D1",
			description: "境界処理の修正",
			tasks: ["T1"],
			maxAttempts: 2,
			expiresAt: now + 60_000,
		},
	],
};
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

function fixture(options: Partial<Parameters<typeof createProjects>[0]> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-projects-test-"));
	const file = join(dir, "test.sqlite");
	const catalog = [
		{
			id: "conversation/0001-init",
			sql: "CREATE TABLE fixture_conversation(value TEXT); CREATE TABLE fixture_dispatch(ref TEXT);",
		},
		...migrations,
	];
	let store = openStore(file, catalog);
	cleanup.push(async () => {
		await store.close();
		rmSync(dir, { recursive: true });
	});
	const service = () => createProjects({ store, now: () => now, ...options });
	return {
		get store() {
			return store;
		},
		service,
		async restart() {
			await store.close();
			store = openStore(file, catalog);
			return service();
		},
	};
}
type Service = ReturnType<typeof createProjects>;
async function enter(
	service: Service,
	text: string,
	projectId?: string,
	conversationId = "a",
	reply?: { requestId: string; contactGeneration: number },
) {
	const input = {
		requestId: crypto.randomUUID(),
		conversationId,
		text,
		projectId,
		replyTo: reply,
	};
	await service.stage(owner, input);
	return service.settleProject(owner, input.requestId);
}
const planner = {
	verifiedInTransaction: () => true,
	prepare: async () => plan,
};

test("pending requirements survive restart and bind replies to the new contact", async () => {
	const f = fixture({ planner });
	const before = f.service();
	const intakeId = crypto.randomUUID();
	await before.stage(owner, {
		requestId: intakeId,
		conversationId: "a",
		text: "検索を改善したい",
	});
	const { projectId, requestId } = await before.settleProject(owner, intakeId, {
		requirements: { replyTo: null, question: "どの検索結果を変えますか？" },
	});
	const service = await f.restart();
	const original = service.turns.context(owner, "a")[0]?.requirements?.question;
	expect(original?.text).toBe("どの検索結果を変えますか？");
	expect(service.workspace(owner).requirementsPending).toHaveLength(1);
	expect(service.workspace("other").requirementsPending).toEqual([]);
	await service.moveContact(owner, projectId, requestId, "b", 0);
	expect(service.turns.context(owner, "a")).toEqual([]);
	const delivered = service.turns.context(owner, "b")[0]?.requirements
		?.question;
	expect(delivered?.id).not.toBe(original?.id);
	expect(delivered?.text).toBe(original?.text);
	const answerId = crypto.randomUUID();
	await service.stage(owner, {
		requestId: answerId,
		conversationId: "b",
		text: "終了日当日の案件も表示してください。",
	});
	const reply = { projectId, replyTo: { requestId, contactGeneration: 1 } };
	await expect(
		service.settleProject(owner, answerId, {
			...reply,
			requirements: { replyTo: original!.id, question: null },
		}),
	).rejects.toThrow("project_revision_changed");
	await service.settleProject(owner, answerId, {
		...reply,
		requirements: { replyTo: delivered!.id, question: null },
	});
	expect(service.workspace(owner).requirementsPending).toEqual([]);
	await expect(
		service.plan(owner, projectId, requestId, AbortSignal.timeout(2_000)),
	).resolves.toMatchObject({ version: { requestId } });
	await service.forget(owner, projectId);
	expect(service.conversation(owner, "b")).toEqual([]);
});

test("intake survives restart, replays once and preserves only project references in ordinary storage", async () => {
	const f = fixture();
	const s = f.service();
	const input = {
		conversationId: "a",
		requestId: crypto.randomUUID(),
		text: "PRIVATE_PROJECT_MARKER",
	};
	await s.stage(owner, input);
	expect(s.list(owner)).toEqual([]);
	expect(
		f.store.read((db) =>
			db.query("SELECT value FROM fixture_conversation").all(),
		),
	).toEqual([]);
	const after = await f.restart();
	const saved = await after.settleProject(owner, input.requestId);
	expect(await after.settleProject(owner, input.requestId)).toEqual(saved);
	expect(after.conversation(owner, "a")).toEqual([saved]);
	expect(after.conversation("other", "a")).toEqual([]);
	expect(
		f.store.read((db) => db.query("SELECT body FROM project_intake").get()),
	).toEqual({ body: null });
	await expect(
		after.stage(owner, { ...input, text: "new text" }),
	).rejects.toThrow("request_conflict");
	await expect(
		after.plan(
			owner,
			saved.projectId,
			saved.requestId,
			new AbortController().signal,
		),
	).rejects.toThrow("project_planner_unverified");
	const continued = await enter(after, "follow up", saved.projectId, "b");
	expect(continued.requestId).not.toBe(saved.requestId);
	expect(continued.projectId).toBe(saved.projectId);
	expect(after.detail(owner, saved.projectId).requests[0]?.previousId).toBe(
		saved.requestId,
	);
	expect(after.conversation(owner, "a")).toEqual([saved]);
	expect(after.conversation(owner, "b")).toEqual([continued]);
	const distinctProject = await enter(after, "unrelated project");
	expect(distinctProject.projectId).not.toBe(saved.projectId);
	await after.forget(owner, saved.projectId);
	expect(after.conversation(owner, "b")).toEqual([]);
	expect(after.list(owner, "PRIVATE_PROJECT_MARKER")).toEqual([]);
	await expect(after.stage(owner, input)).rejects.toThrow("project_not_found");
});

test("approval checks the precise version, reply order and authority before atomic acceptance", async () => {
	let verified = false;
	let fail = false;
	const f = fixture({
		planner,
		execution: {
			verifiedInTransaction: () => verified,
			acceptInTransaction(db) {
				db.run("INSERT INTO fixture_dispatch(ref) VALUES (?)", ["receipt"]);
				if (fail) throw new Error("fixture_accept_failed");
				return "receipt";
			},
			activeInTransaction: () => [],
			forgetInTransaction: () => {},
		},
	});
	const s = f.service();
	const {
		projectId,
		requestId,
		id: original,
	} = await enter(s, "Make a search form");
	const pending = await s.plan(
		owner,
		projectId,
		requestId,
		new AbortController().signal,
	);
	const decision: ApprovalInput = {
		operationId: crypto.randomUUID(),
		projectId,
		requestId,
		presentationId: pending.presentationId,
		versionHash: pending.version.hash,
		conversationId: "a",
		contactGeneration: 0,
		replyId: original,
		decision: "approve",
		delegations: [],
	};
	await expect(s.decide(owner, decision)).rejects.toThrow(
		"project_revision_changed",
	);
	const reply = await enter(s, "この版で実装を開始してよい", projectId, "a", {
		requestId,
		contactGeneration: 0,
	});
	const approval = { ...decision, replyId: reply.id };
	await expect(s.decide(owner, approval)).rejects.toThrow(
		"project_execution_unverified",
	);
	verified = true;
	fail = true;
	await expect(s.decide(owner, approval)).rejects.toThrow(
		"fixture_accept_failed",
	);
	const counts = () =>
		f.store.read((db) => [
			db.query("SELECT * FROM fixture_dispatch").all().length,
			db.query("SELECT * FROM project_approvals").all().length,
		]);
	expect(counts()).toEqual([0, 0]);
	fail = false;
	await expect(
		s.decide(owner, { ...approval, delegations: ["invented"] }),
	).rejects.toThrow("project_delegation_invalid");
	expect(await s.decide(owner, approval)).toEqual({ executionRef: "receipt" });
	expect(await s.decide(owner, approval)).toEqual({ executionRef: "receipt" });
	expect(counts()).toEqual([1, 1]);
	await s.moveContact(owner, projectId, requestId, "b", 0);
	await expect(
		s.plan(owner, projectId, requestId, new AbortController().signal),
	).rejects.toThrow("project_revision_changed");
});

test("moving the window preserves the project, invalidates old answers and presents the same version again", async () => {
	const s = fixture({ planner }).service();
	const { projectId, requestId } = await enter(s, "Change the form");
	const first = await s.plan(
		owner,
		projectId,
		requestId,
		new AbortController().signal,
	);
	const old = await enter(s, "見送る", projectId, "a", {
		requestId,
		contactGeneration: 0,
	});
	expect(s.detail(owner, projectId).requests[0]?.conversationId).toBe("a");
	const moved = await s.moveContact(owner, projectId, requestId, "b", 0);
	expect(moved).toMatchObject({
		versionId: first.version.id,
		conversationId: "b",
		contactGeneration: 1,
	});
	expect(moved.presentationId).not.toBe(first.presentationId);
	expect(s.conversation(owner, "b")).toEqual([
		expect.objectContaining({
			id: moved.presentationId,
			text: expect.stringContaining("引き継いだ計画です。"),
		}),
	]);
	await expect(
		s.moveContact(owner, projectId, requestId, "c", 0),
	).rejects.toThrow("project_revision_changed");
	const lateApproval: ApprovalInput = {
		operationId: crypto.randomUUID(),
		projectId,
		requestId,
		presentationId: first.presentationId,
		versionHash: first.version.hash,
		conversationId: "a",
		contactGeneration: 0,
		replyId: old.id,
		decision: "decline",
		delegations: [],
	};
	await expect(s.decide(owner, lateApproval)).rejects.toThrow(
		"project_revision_changed",
	);
	const reply = await enter(s, "見送る", projectId, "b", {
		requestId,
		contactGeneration: 1,
	});
	await expect(
		s.decide(owner, {
			...lateApproval,
			replyId: reply.id,
			presentationId: moved.presentationId!,
			conversationId: "b",
			contactGeneration: 1,
		}),
	).resolves.toEqual({ executionRef: null });
});

test("withdrawing keeps the history available and forgetting removes the affected inputs and editions across restart", async () => {
	const f = fixture({ planner });
	const s = f.service();
	const original = await enter(s, "最初の独立した記録");
	const next = await enter(s, "検索から消える入力", original.projectId, "b");
	await s.plan(
		owner,
		next.projectId,
		next.requestId,
		AbortSignal.timeout(1000),
	);
	const descendant = await enter(s, "前の変更の続き", original.projectId, "c");
	await s.plan(
		owner,
		descendant.projectId,
		descendant.requestId,
		AbortSignal.timeout(1000),
	);
	await s.withdraw(owner, next.projectId, next.requestId);
	expect(s.turns.context(owner, "b")).toEqual([]);
	expect(s.turns.context(owner, "c")).toEqual([]);
	expect(s.conversation(owner, "b")[0]?.text).toContain("撤回済み");
	expect(s.detail(owner, original.projectId).versions).toHaveLength(2);
	await s.forgetSource(owner, next.projectId, next.id);
	const reopened = await f.restart();
	expect(
		reopened.detail(owner, original.projectId).requests.map(({ id }) => id),
	).toEqual([original.requestId]);
	expect(reopened.detail(owner, original.projectId).versions).toEqual([]);
	expect(reopened.conversation(owner, "b")).toEqual([]);
	expect(reopened.conversation(owner, "c")).toEqual([]);
	expect(
		f.store.read((db) => db.query("PRAGMA foreign_key_check").all()),
	).toEqual([]);
});

import { expect, test } from "bun:test";
import type {
	GoalProgress,
	GoalReplyWorkPort,
} from "eumenes-agency/agenda/runtime";
import type { InitiativeMemory } from "../../domains/memory";
import { goalMemoryPosition } from "../../domains/goals";
import { access, fixture } from "./goal-progress.fixture";
import { PROFILE_SCOPE } from "../../domains/memory/contracts";

function exercise() {
	let seq = 1,
		bad = false,
		hidden = false,
		selectedRevision = 1;
	const item = (itemId: string, semanticKey: string, text: string) => ({
		scopeKey: PROFILE_SCOPE,
		itemId,
		semanticKey,
		subject: "self",
		kind: "constraint",
		revision: 1,
		status: "active",
		value: { text },
		origin: "user_confirmed",
		evidence: [],
		validFromMs: null as number | null,
		validUntilMs: null as number | null,
	});
	const rows = [item("one", "line-A", "時刻表 1")];
	const memory = {
		readyInTransaction: () => true,
		stateItemsInTransaction: () => rows,
		marksInTransaction: () => (hidden ? new Map([["one", {}]]) : new Map()),
		referenceInputs: {
			targetOf: () => null,
			generationInTransaction: () => String(seq),
			captureInTransaction: (
				_db: unknown,
				{ itemIds }: { itemIds: string[] },
			) => ({ complete: true, sources: itemIds.map((id) => "memory:" + id) }),
			changesInTransaction: (_db: unknown, after: number) => ({
				changes:
					after < seq
						? [
								{
									seq,
									scopeKey: PROFILE_SCOPE,
									targetId: "one",
									targetType: "state_item",
								},
							]
						: [],
				nextAfterSeq: bad ? seq + 1 : seq,
				hasMore: false,
			}),
		},
	} as unknown as InitiativeMemory;
	const port = {
		memory,
		principal: access.principal,
		scope: "work",
		enabled: () => true,
		resolve: () => ({ itemId: "one", revision: selectedRevision }),
	};
	const f = fixture(
		() => {
			throw Error("not expected");
		},
		{ memoryChanges: port },
	);
	// This fixture drives the writer directly so a conflicting or missing page can be inspected before retry.
	f.progress.close();
	const notify = () =>
		f.store.write((db) => f.progress.notifyMemoryInTransaction(db));
	const cursor = () =>
		f.store.read((db) => goalMemoryPosition(db, port)?.position);
	const sample = async () => {
		const key = await f.register();
		await f.store.write((db) => {
			const row = f.goals.progressInTransaction(db, access, key)!;
			f.goals.transitionProgressInTransaction(
				db,
				access,
				key,
				row.progressVersion,
				(current) => ({
					phase: "needs_user",
					deliveryConversationId: "ao",
					state: {
						...current.state,
						criteria: ["near", "far"].map((id, i) => ({
							id,
							text: i ? "15分" : "8分",
							sourceQuote: null,
							status: "passed" as const,
							evidenceRefs: [id],
						})),
						questions: ["near", "far"].map((id) => ({
							ref: "ask-" + id,
							criterionIds: [id],
							missing: id,
							question: id,
							delivered: id === "far",
						})),
						evidence: ["near", "far"].map((ref) => ({
							ref,
							version: "orig",
							summary: ref,
							digest: ref,
						})),
					},
				}),
			);
		});
		return key;
	};
	type Action = Parameters<GoalReplyWorkPort["update"]>[0]["action"];
	const apply = (
		row: GoalProgress,
		action: Action,
		quote = "今回は10分以内",
		criterionIds = ["far"],
	) =>
		f.store.write((db) =>
			f.progress.setConditionInTransaction(
				db,
				{ ...row, deliveryConversationId: "ao" },
				{
					action,
					quote,
					criterionIds,
					progressVersion: row.progressVersion,
					slot: 1,
					goalId: row.goalId,
					revision: row.goalRevision,
					priority: null,
					design: null,
					desiredState: null,
					memoryRef: "m1",
				},
				{ text: quote, id: "instruction", memoryRefs: ["memory:one"] },
			),
		);
	return {
		f,
		sample,
		apply,
		notify,
		cursor,
		item,
		rows,
		update: () => seq++,
		hide: () => (hidden = true),
		breakPage: () => (bad = true),
		stale: () => selectedRevision++,
	};
}
test("a goal-only correction invalidates its pending question but preserves the independent proven option", async () => {
	const { f, sample, apply } = exercise();
	try {
		const key = await sample();
		const initial = f.state(key);
		await apply(initial, "set_condition");
		const after = f.state(key);
		expect(after.state.criteria.map((c) => c.status)).toEqual([
			"passed",
			"open",
		]);
		expect(after.state.questions[0]?.resolution).toBeUndefined();
		expect(after.state.questions[1]?.resolution).toBeDefined();
		expect(
			after.state.evidence.find((e) => e.dependency?.origin === "user")
				?.summary,
		).toBe("今回は10分以内");
		expect(f.state(await f.register(2)).state.evidence).toHaveLength(0);
		await expect(apply(initial, "set_condition", "古い条件")).rejects.toThrow();
		const dropped = await apply(after, "clear_condition", "今回の条件を解除");
		expect(
			dropped.state.evidence.some((e) => e.dependency?.origin === "user"),
		).toBe(false);
	} finally {
		await f.close();
	}
});
test("memory reader accepts sparse pages and a newly published source, rejects conflict and cursor gaps atomically", async () => {
	const { f, sample, apply, cursor, notify, rows, item, update, breakPage } =
		exercise();
	try {
		const key = await sample();
		await apply(f.state(key), "watch_memory", "この路線を追う");
		expect((await notify()).affected).toHaveLength(0);
		expect(cursor()).toBe(1);
		const version = f.state(key).progressVersion;
		update();
		update();
		rows.push(item("different", "line-B", "別路線"), {
			...item("expired", "line-A", "旧版"),
			validUntilMs: 2,
		});
		expect(await notify()).toEqual({ affected: [], position: 3 });
		expect(f.state(key).progressVersion).toBe(version);
		update();
		rows.push(item("new", "line-A", "臨時便"));
		expect((await notify()).affected[0]?.criterionIds).toEqual(["far"]);
		expect(f.state(key).state.evidence.map((e) => e.summary)).toContain(
			"臨時便",
		);
		expect((await notify()).affected).toHaveLength(0);
		update();
		rows[0]!.value.text = "同版の別内容";
		await expect(notify()).rejects.toThrow("version_conflict");
		expect(cursor()).toBe(4);
		rows[0]!.revision++;
		breakPage();
		await expect(notify()).rejects.toThrow("memory_feed_gap");
		expect(cursor()).toBe(4);
	} finally {
		await f.close();
	}
});
test("stale short references, marked material and late answers do not revive a superseded condition", async () => {
	const { f, sample, apply, stale, hide, update, notify } = exercise();
	try {
		const key = await sample();
		await apply(f.state(key), "watch_memory");
		await notify();
		hide();
		update();
		await notify();
		expect(
			f.state(key).state.evidence.some((e) => e.ref === "memory:one"),
		).toBe(false);
		stale();
		await expect(apply(f.state(key), "watch_memory")).rejects.toThrow();
		const result = await f.store.write((db) =>
			f.goals.answerGoalQuestionInTransaction(
				db,
				access,
				key,
				"ask-far",
				"old",
				200,
			),
		);
		expect(["stale", "conflict"]).toContain(result.status);
	} finally {
		await f.close();
	}
});

test("a watched source expires while idle, without any other commit or user input", async () => {
	const { f, sample, apply, notify, rows } = exercise();
	try {
		const key = await sample();
		rows[0]!.validUntilMs = 55;
		await apply(f.state(key), "watch_memory");
		await notify();
		const evidence = () =>
			f.state(key).state.evidence.some((e) => e.ref === "memory:one");
		expect(evidence()).toBe(true);
		f.progress.listen();
		f.advance(36);
		const { waitFor } = await import("../../infrastructure/wait-for");
		await waitFor(() => !evidence(), { timeout: 1000 });
		expect(f.state(key).state.criteria[0]?.status).toBe("passed");
		expect(f.decisions()).toBe(0);
	} finally {
		await f.close();
	}
});

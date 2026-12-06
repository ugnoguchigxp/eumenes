import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import { createConversationService, migrations } from "..";
import { estimateTextTokens } from "../../../infrastructure/context-budget";

/**
 * What the conversation's input is built from (the conversation input specification, sections 6.3, 6.1.1, 7.4 and
 * 11): the utterances, the cut and the state versions, and how a forget or a correction reaches them.
 */
const dirs: string[] = [];
const stores: SqliteStore[] = [];
afterEach(async () => {
	for (const s of stores.splice(0)) await s.close().catch(() => {});
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-conversation-input-"));
	dirs.push(dir);
	const store = openStore(join(dir, "db.sqlite3"), migrations);
	stores.push(store);
	const conversation = createConversationService(store, {
		clock: () => "2026-10-27T00:00:00.000Z",
	});
	return { store, conversation, input: conversation.input };
}

const say = (
	speaker: "user" | "agent",
	text: string,
	messageId: string | null,
) => ({
	conversationId: "c1",
	speaker,
	text,
	messageId,
	at: "2026-10-27T00:00:00.000Z",
});

test("utterances are numbered in order, a message's utterance is written once, and only standing ones are read", async () => {
	const { store, input } = setup();
	await store.write((db) => {
		expect(
			input.appendUtteranceInTransaction(db, say("user", "A", "m1"))?.seq,
		).toBe(1);
		expect(
			input.appendUtteranceInTransaction(db, say("agent", "a", "m2"))?.seq,
		).toBe(2);
		// A second delivery report of the same reply adds nothing.
		expect(
			input.appendUtteranceInTransaction(db, say("agent", "a", "m2")),
		).toBeNull();
		// An announcement has no message of its own.
		expect(
			input.appendUtteranceInTransaction(db, say("agent", "予告", null))?.seq,
		).toBe(3);
	});
	store.read((db) => {
		expect(
			input.utterancesAfterInTransaction(db, "c1", 1).map((u) => u.text),
		).toEqual(["a", "予告"]);
		expect(
			input.latestUtterancesInTransaction(db, "c1", 2).map((u) => u.seq),
		).toEqual([2, 3]);
	});
});

test("a forget keeps only that an utterance existed, cuts the next input when it was shown, and moves the revision", async () => {
	const { store, input } = setup();
	const cut = await store.write((db) => {
		input.appendUtteranceInTransaction(db, say("user", "住所は鎌倉", "m1"));
		input.appendUtteranceInTransaction(db, say("agent", "了解", "m2"));
		return input.writeCutInTransaction(db, "c1", {
			seq: 0,
			systemDigest: "s",
			memoryDigest: "m",
			at: "t",
		});
	});
	expect(cut).toMatchObject({ seq: 0, revision: 1, due: null });
	const changed = await store.write((db) =>
		input.retractUtterancesInTransaction(db, ["m1"], "later"),
	);
	expect(changed).toEqual(["c1"]);
	store.read((db) => {
		expect(
			input.utterancesAfterInTransaction(db, "c1", 0).map((u) => u.text),
		).toEqual(["了解"]);
		const row = db
			.query(
				"SELECT text, retracted_at FROM conversation_utterances WHERE message_id = 'm1'",
			)
			.get() as { text: string; retracted_at: string };
		expect(row).toEqual({ text: "", retracted_at: "later" });
		expect(input.cutInTransaction(db, "c1")).toMatchObject({
			revision: 2,
			due: "forget",
		});
	});
	// A new cut clears the due mark and keeps the revision (a generation drawn before it stands).
	await store.write((db) =>
		input.writeCutInTransaction(db, "c1", {
			seq: 1,
			systemDigest: "s",
			memoryDigest: "m",
			at: "t2",
		}),
	);
	expect(store.read((db) => input.cutInTransaction(db, "c1"))).toMatchObject({
		seq: 1,
		revision: 2,
		due: null,
	});
});

test("retracting a message reaches its utterance and drops the state made from the conversation", async () => {
	const { store, conversation, input } = setup();
	await store.write((db) => {
		conversation.appendInTransaction(db, {
			id: "m1",
			conversationId: "c1",
			role: "user",
			text: "秘密",
			createdAt: "2026-10-27T00:00:00.000Z",
			runId: null,
		});
		input.appendUtteranceInTransaction(db, say("user", "秘密", "m1"));
		input.appendStateInTransaction(db, "c1", {
			expectedVersion: 0,
			body: { topic: "秘密の話", decisions: [], open: [], records: [] },
			basedOnSeq: 1,
			at: "t",
		});
		conversation.retractInTransaction(db, { messageId: "m1" });
	});
	store.read((db) => {
		expect(input.utterancesAfterInTransaction(db, "c1", 0)).toEqual([]);
		expect(input.latestStateInTransaction(db, "c1")).toBeNull();
	});
});

test("a correction rewrites the user's utterance in place, never the announcement sharing its message, and moves the revision", async () => {
	const { store, input } = setup();
	await store.write((db) => {
		input.appendUtteranceInTransaction(db, say("user", "鎌倉", "m1"));
		input.appendUtteranceInTransaction(db, say("agent", "調べますね。", "m1"));
		input.writeCutInTransaction(db, "c1", {
			seq: 0,
			systemDigest: "s",
			memoryDigest: "m",
			at: "t",
		});
		expect(input.correctUtterancesInTransaction(db, "m1", "七里ヶ浜")).toEqual([
			"c1",
		]);
	});
	store.read((db) => {
		expect(
			input.utterancesAfterInTransaction(db, "c1", 0).map((u) => u.text),
		).toEqual(["七里ヶ浜", "調べますね。"]);
		expect(
			input.utterancesAfterInTransaction(db, "c1", 0)[0]!.estimatedTokens,
		).toEqual({ text: estimateTextTokens("七里ヶ浜"), tools: 0 });
		expect(input.cutInTransaction(db, "c1")!.revision).toBe(2);
	});
});

test("an agent's utterance keeps its turn's tool calls, written once, and a forget takes them out with its text", async () => {
	const { store, input } = setup();
	const find = { name: "find_toolchain", arguments: "{}", result: "{}" };
	const handed = { name: "delegate", arguments: "{}", result: '{"todo":"t1"}' };
	await store.write((db) => {
		input.appendUtteranceInTransaction(db, {
			...say("user", "猫の絵を描いて", "m1"),
			toolCalls: [find],
		});
		// The announcement reaches the user before its work is handed over: its calls join it when the turn ends.
		input.appendUtteranceInTransaction(db, say("agent", "描きますね。", "m1"));
		expect(
			input.attachToolCallsInTransaction(db, {
				conversationId: "c1",
				messageId: "m1",
				toolCalls: [find, handed],
			}),
		).toBe(true);
		expect(
			input.attachToolCallsInTransaction(db, {
				conversationId: "c1",
				messageId: "m1",
				toolCalls: [handed],
			}),
		).toBe(false);
		input.appendUtteranceInTransaction(db, {
			...say("agent", "どうぞ。", "m2"),
			toolCalls: [find],
			notice: "[ホストの知らせ] t1「絵」が終わりました（成功）。",
		});
	});
	store.read((db) => {
		expect(
			input.utterancesAfterInTransaction(db, "c1", 0).map((u) => u.toolCalls),
		).toEqual([[], [find, handed], [find]]);
		expect(
			input
				.utterancesAfterInTransaction(db, "c1", 0)
				.map((u) => u.estimatedTokens?.tools),
		).toEqual([
			0,
			estimateTextTokens(JSON.stringify([find, handed])),
			estimateTextTokens(JSON.stringify([find])),
		]);
		expect(
			input.utterancesAfterInTransaction(db, "c1", 0).map((u) => u.notice),
		).toEqual([
			null,
			null,
			"[ホストの知らせ] t1「絵」が終わりました（成功）。",
		]);
	});
	await store.write((db) =>
		input.retractUtterancesInTransaction(db, ["m1"], "later"),
	);
	store.read((db) => {
		expect(
			db
				.query(
					"SELECT tool_exchange_json FROM conversation_utterances WHERE message_id = 'm1'",
				)
				.all(),
		).toEqual([{ tool_exchange_json: null }, { tool_exchange_json: null }]);
	});
});

test("a state version is appended only on the version it was made from", async () => {
	const { store, input } = setup();
	const body = {
		topic: "曲",
		decisions: [{ text: "速い曲" }],
		open: [],
		records: [],
	};
	await store.write((db) => {
		expect(
			input.appendStateInTransaction(db, "c1", {
				expectedVersion: 0,
				body,
				basedOnSeq: 3,
				at: "t",
			}),
		).toMatchObject({ version: 1, basedOnSeq: 3, body });
		// Another writer came first: the stale one is refused.
		expect(
			input.appendStateInTransaction(db, "c1", {
				expectedVersion: 0,
				body,
				basedOnSeq: 4,
				at: "t",
			}),
		).toBeNull();
		expect(
			input.appendStateInTransaction(db, "c1", {
				expectedVersion: 1,
				body,
				basedOnSeq: 5,
				at: "t",
			})?.version,
		).toBe(2);
	});
	expect(
		store.read((db) => input.latestStateInTransaction(db, "c1"))?.basedOnSeq,
	).toBe(5);
});

test("forgetting also scrubs obsolete summary versions and leaves unrelated versions intact", async () => {
	const { store, input } = setup();
	await store.write((db) => {
		const base = {
			conversationId: "c1",
			baseCutRevision: 1,
			coveredFromSeq: 1,
			coveredThroughSeq: 3,
			kind: "mechanical" as const,
			at: "2026-11-22T00:00:00Z",
			tokenEstimate: 8,
		};
		for (const id of ["old", "current", "unrelated"])
			input.replaceActiveSummaryInTransaction(db, {
				...base,
				id,
				sourceRefs: [id === "unrelated" ? "other" : "m1"],
				text: id,
			});
		input.retractUtterancesInTransaction(db, ["m1"], base.at);
		expect(
			db
				.query("SELECT id,summary_text FROM conversation_summaries ORDER BY id")
				.all(),
		).toEqual([
			{ id: "current", summary_text: "" },
			{ id: "old", summary_text: "" },
			{ id: "unrelated", summary_text: "unrelated" },
		]);
		expect(input.activeSummaryInTransaction(db, "c1")?.id).toBe("unrelated");
	});
});

test("upgrading legacy summaries retires unverifiable text once and keeps the conversation and cut position", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-legacy-summary-"));
	dirs.push(dir);
	const file = join(dir, "db.sqlite3");
	const legacy = openStore(
		file,
		migrations.slice(
			0,
			migrations.findIndex(
				(m) => m.id === "conversation/0021-reset-unverified-summaries",
			),
		),
	);
	const summary = {
		id: "old",
		conversationId: "c1",
		baseCutRevision: 1,
		coveredFromSeq: 1,
		coveredThroughSeq: 1,
		text: "unverified text",
		sourceRefs: ["m1"],
		tokenEstimate: 3,
		kind: "llm" as const,
		at: "2026-11-22T00:00:00Z",
	};
	const before = await legacy.write((db) => {
		const input = createConversationService(legacy).input;
		db.query(
			`INSERT INTO conversation_utterances
			(conversation_id, seq, speaker, text, message_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		).run("c1", 1, "user", "元の発言", "m1", summary.at);
		input.replaceActiveSummaryInTransaction(db, summary);
		return input.writeCutInTransaction(db, "c1", {
			seq: 1,
			systemDigest: "s",
			memoryDigest: "m",
			at: summary.at,
		});
	});
	await legacy.close();
	const upgraded = openStore(file, migrations);
	try {
		const input = createConversationService(upgraded).input;
		await upgraded.write((db) => {
			expect(input.activeSummaryInTransaction(db, "c1")).toBeNull();
			expect(input.utterancesAfterInTransaction(db, "c1", 0)[0]?.text).toBe(
				"元の発言",
			);
			expect(input.cutInTransaction(db, "c1")).toMatchObject({
				seq: 1,
				revision: before.revision + 1,
			});
			input.replaceActiveSummaryInTransaction(db, {
				...summary,
				id: "verified",
				text: "updated",
			});
		});
	} finally {
		await upgraded.close();
	}
	const reopened = openStore(file, migrations);
	stores.push(reopened);
	expect(
		reopened.read(
			(db) =>
				createConversationService(reopened).input.activeSummaryInTransaction(
					db,
					"c1",
				)?.id,
		),
	).toBe("verified");
});

test("clearing staged summaries supersedes pending rows without touching the active summary", async () => {
	const { store, input } = setup();
	await store.write((db) => {
		const base = {
			conversationId: "c1",
			baseCutRevision: 1,
			coveredFromSeq: 1,
			coveredThroughSeq: 3,
			sourceRefs: ["m1"],
			tokenEstimate: 5,
			kind: "llm" as const,
			at: "2026-11-23T00:00:00Z",
		};
		input.replaceActiveSummaryInTransaction(db, {
			...base,
			id: "active-1",
			text: "active",
		});
		input.saveStagedSummaryInTransaction(db, {
			...base,
			id: "staged-1",
			coveredThroughSeq: 6,
			text: "staged",
		});
		expect(input.stagedSummaryInTransaction(db, "c1", 1)?.id).toBe("staged-1");
		input.clearStagedSummariesInTransaction(db, "c1");
		expect(input.stagedSummaryInTransaction(db, "c1", 1)).toBeNull();
		expect(input.activeSummaryInTransaction(db, "c1")?.id).toBe("active-1");
	});
});

test("utterances persist screenScope and recordScreenOutcome updates the matching session or creates one line", async () => {
	const { store, input } = setup();
	const scope = {
		artifactRevisionId: "artifact:othello.board@2",
		sessionId: "sess-1",
		title: "オセロ",
	};
	await store.write((db) => {
		input.appendUtteranceInTransaction(db, {
			conversationId: "c1",
			speaker: "user",
			text: "d3に置いて",
			messageId: "m1",
			at: "2026-12-06T00:00:00Z",
			screenScope: scope,
		});
		input.appendUtteranceInTransaction(db, {
			conversationId: "c1",
			speaker: "agent",
			text: "置きました",
			messageId: "m2",
			at: "2026-12-06T00:00:01Z",
			screenScope: scope,
		});
		input.recordScreenOutcomeInTransaction(db, {
			conversationId: "c1",
			screenScope: scope,
			outcome: "オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石）",
			at: "2026-12-06T00:00:02Z",
		});
		// Duplicate outcome for the same session is ignored.
		input.recordScreenOutcomeInTransaction(db, {
			conversationId: "c1",
			screenScope: scope,
			outcome: "オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石）",
			at: "2026-12-06T00:00:03Z",
		});
		// A session with no chat utterances gets one synthetic summary line, also idempotently.
		const silentScope = {
			artifactRevisionId: "artifact:chess.board@1",
			sessionId: "sess-2",
			title: "チェス",
		};
		input.recordScreenOutcomeInTransaction(db, {
			conversationId: "c1",
			screenScope: silentScope,
			outcome: "チェスの対局結果 利用者の勝ち（チェックメイト）",
			at: "2026-12-06T00:01:00Z",
		});
		input.recordScreenOutcomeInTransaction(db, {
			conversationId: "c1",
			screenScope: silentScope,
			outcome: "チェスの対局結果 利用者の勝ち（チェックメイト）",
			at: "2026-12-06T00:01:01Z",
		});
	});
	const all = store.read((db) =>
		input.utterancesAfterInTransaction(db, "c1", 0),
	);
	expect(all).toHaveLength(3);
	expect(all[0]!.screenScope).toEqual(scope);
	expect(all[1]!.screenScope).toEqual({
		...scope,
		outcomes: ["オセロの対局結果 利用者の勝ち（利用者 40石、相手 24石）"],
	});
	expect(all[2]).toMatchObject({
		speaker: "agent",
		messageId: null,
		text: "（画面「チェス」で対局した。チェスの対局結果 利用者の勝ち（チェックメイト））",
		screenScope: {
			artifactRevisionId: "artifact:chess.board@1",
			sessionId: "sess-2",
			title: "チェス",
			outcomes: ["チェスの対局結果 利用者の勝ち（チェックメイト）"],
		},
	});
});

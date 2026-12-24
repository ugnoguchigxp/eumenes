import { afterEach, describe, expect, test } from "bun:test";
import {
	appendFileSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TerminalEvent } from "../contracts";
import * as repository from "../repository";
import { hooked, requestOf } from "./terminals.fixture";
import { waitFor } from "../../../infrastructure/wait-for";
import { createLedger } from "../service/ledger";
import type { Runtime } from "../service/types";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
	while (cleanups.length) {
		await cleanups.pop()!();
	}
});

test("rolled-back terminal events are not published when their IDs and sequences are reused", async () => {
	const h = hooked();
	cleanups.push(() => h.close());
	const ledger = createLedger({
		options: { store: h.store },
		nowIso: () => new Date().toISOString(),
	} as Runtime);
	const unsubscribe = h.store.onCommit(ledger.flushCommitted);
	cleanups.push(() => {
		unsubscribe();
		ledger.stopObserving?.();
	});
	const received: string[] = [];
	ledger.onEventCommitted((event) => received.push(event.summary ?? ""));
	const event = {
		id: "fixture",
		conversationId: null,
		terminalSessionId: "fixture",
		terminalRun: 1,
		kind: "completed",
		source: "manual",
	} as const;
	await expect(
		h.store.write((tx) => {
			ledger.recordEventIn(tx, { ...event, summary: "rolled back" });
			throw new Error("test rollback");
		}),
	).rejects.toThrow("test rollback");
	await h.store.write((tx) => {
		tx.run("SAVEPOINT record");
		ledger.recordEventIn(tx, { ...event, summary: "rolled back to savepoint" });
		tx.run("ROLLBACK TO SAVEPOINT record");
		tx.run("RELEASE SAVEPOINT record");
		ledger.recordEventIn(tx, { ...event, summary: "committed" });
	});
	expect(received).toEqual(["committed"]);
});

describe("terminals event ledger & detection", () => {
	test("origin execution request supports reserveSteer, PostToolBatch steer event, and parent-only finished notices", async () => {
		const h = hooked();
		cleanups.push(() => h.close());

		const finishedCommitted: string[] = [];
		const eventsCommitted: TerminalEvent[] = [];
		h.terminals.onFinishedCommitted((ev) =>
			finishedCommitted.push(ev.attemptId),
		);
		h.terminals.onEventCommitted((ev) => eventsCommitted.push(ev));

		const a = await h.enqueue({
			owner: "direct",
			target: "current",
			origin: "execution",
			conversationId: "conv-exec",
			prompt: "初期タスクを実行して",
			exclusiveGroup: undefined,
		});
		await h.hook(0, { hook_event_name: "SessionStart", source: "startup" });
		await h.hook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "p1",
			prompt: a.prompt,
		});
		h.store.readSnapshot((db) => {
			const state = h.terminals.conversationStateInTransaction(db, "conv-exec");
			expect(state?.alive).toBe(true);
			const heads = h.terminals.conversationVersionsInTransaction(db, [
				"idle",
				"conv-exec",
			]);
			expect([...heads]).toEqual([
				[
					"conv-exec",
					{
						alive: true,
						activity: state!.activity,
						seq: state!.recentEvents.at(-1)?.seq ?? 0,
					},
				],
			]);
		});

		const c = await h.enqueue({
			owner: "direct",
			target: "current",
			origin: "execution",
			conversationId: "conv-exec",
			prompt: "追加でテストも書いて",
			exclusiveGroup: undefined,
		});
		expect(
			(await h.terminals.reserveSteer(c.attemptId, a.attemptId, "conv-exec"))
				.status,
		).toBe("steer_waiting");

		const claim = {
			kind: "claim" as const,
			sessionId: h.spawned[0]!.claudeId,
			promptId: "p1",
			batchId: "a".repeat(64),
			expiresAt: Date.now() + 5000,
		};
		const s = h.spawned[0]!;
		const claimed = await h.terminals.steerHook(s.sessionId!, s.token!, claim);
		expect(claimed).toEqual({
			requestId: c.attemptId,
			text: "追加でテストも書いて",
		});
		const acked = await h.terminals.steerHook(s.sessionId!, s.token!, {
			...claim,
			kind: "received",
			requestId: c.attemptId,
		});
		expect(acked).toBeUndefined();
		expect(h.state(c.attemptId)).toBe("delivered");

		await h.hook(0, {
			hook_event_name: "Stop",
			prompt_id: "p1",
			last_assistant_message: "追加テスト込みで完了しました。",
		});

		expect(h.state(a.attemptId)).toBe("completed");
		expect(h.state(c.attemptId)).toBe("completed");
		// Steering invariant: onFinishedCommitted fires once for parent request only.
		expect(finishedCommitted).toEqual([a.attemptId]);

		const events = h.store.read((db) =>
			h.terminals.recentEventsInTransaction(db, "conv-exec", 10),
		);
		expect(events.map((e) => [e.kind, e.source])).toEqual([
			["started", "request"],
			["steered", "queued_steer"],
			["completed", "request"],
		]);
		expect(eventsCommitted.map((e) => e.kind)).toEqual([
			"started",
			"steered",
			"completed",
		]);
		expect(events[1]!.attemptId).toBe(a.attemptId);
		expect(events[1]!.steerRequestId).toBe(c.attemptId);
	});

	test("detects Esc interrupt from validated transcript_path and rejects paths outside transcriptRoot", async () => {
		const root = mkdtempSync(join(tmpdir(), "eumenes-transcripts-"));
		const outside = mkdtempSync(join(tmpdir(), "eumenes-outside-"));
		cleanups.push(() => {
			rmSync(root, { recursive: true, force: true });
			rmSync(outside, { recursive: true, force: true });
		});
		const h = hooked({ transcriptRoot: root, sweepMs: 50 });
		cleanups.push(() => h.close());

		const projectDir = join(root, "proj");
		mkdirSync(projectDir, { recursive: true });
		const transcriptPath = join(projectDir, "claude.jsonl");
		const outsideTranscript = join(outside, "evil.jsonl");
		writeFileSync(transcriptPath, `${JSON.stringify({ type: "init" })}\n`);
		writeFileSync(
			outsideTranscript,
			`${JSON.stringify({
				type: "user",
				rowSource: "harness",
				sessionId: "bogus",
				message: {
					role: "user",
					content: [
						{
							type: "text",
							text: "[Request interrupted by user for tool use]",
						},
					],
				},
			})}\n`,
		);

		const a = await h.enqueue({
			owner: "direct",
			target: "current",
			origin: "execution",
			conversationId: "conv-esc",
			prompt: "長時間作業を開始して",
			exclusiveGroup: undefined,
		});
		// Rejected outside path first: must NOT be accepted.
		await h.hook(0, {
			hook_event_name: "SessionStart",
			source: "startup",
			transcript_path: outsideTranscript,
		});
		// Accepted inside path:
		await h.hook(0, {
			hook_event_name: "SessionStart",
			source: "startup",
			transcript_path: transcriptPath,
		});
		await h.hook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "p1",
			prompt: a.prompt,
		});

		// Append oversized prompt_snapshot (>100 KB) followed by real Esc interrupt line.
		const snapshotLine = JSON.stringify({
			type: "prompt_snapshot",
			payload: "x".repeat(120_000),
		});
		const interruptLine = JSON.stringify({
			type: "user",
			rowSource: "harness",
			interruptedMessageId: "msg_123",
			sessionId: h.spawned[0]!.claudeId,
			promptId: "p1",
			message: {
				role: "user",
				content: [
					{ type: "text", text: "[Request interrupted by user for tool use]" },
				],
			},
		});
		appendFileSync(transcriptPath, `${snapshotLine}\n${interruptLine}\n`);

		const view = h.terminals.list().sessions[0]!;
		h.terminals.input(view.id, "\x1b");
		await waitFor(() => h.state(a.attemptId) === "interrupted", {
			timeout: 2000,
		});

		const reqView = h.view(a.attemptId)!;
		expect(reqView.state).toBe("interrupted");
		expect(reqView.reason).toBe("interrupted_by_person");
		expect(h.terminals.list().sessions[0]!.activity).toBe("idle");

		// Manual correction after Esc interrupt steals attemptId context and tracks PostToolUse + Stop.
		await h.hook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "p-manual",
			prompt: "ぷにぷにドロップのルールで対戦相手として修正して",
		});
		await h.hook(0, {
			hook_event_name: "PostToolUse",
			prompt_id: "p-manual",
			tool_name: "Edit",
			tool_input: { file_path: join(h.dir, "src", "game.ts") },
		});
		await h.hook(0, {
			hook_event_name: "Stop",
			prompt_id: "p-manual",
			last_assistant_message: "ぷにぷにドロップ対応を完了しました。",
		});

		const events = h.store.read((db) =>
			h.terminals.recentEventsInTransaction(db, "conv-esc", 10),
		);
		expect(
			events.map((e) => [e.kind, e.source, e.reason, e.attemptId]),
		).toEqual([
			["started", "request", null, a.attemptId],
			["stopped", "request", "interrupted_by_person", a.attemptId],
			["steered", "manual", "manual_correction", a.attemptId],
			["completed", "manual", null, a.attemptId],
		]);
		expect(events[3]!.files).toEqual(["src/game.ts"]);
		expect(events[3]!.summary).toBe("ぷにぷにドロップ対応を完了しました。");
	});

	test("standalone manual turn and UserPromptSubmit superseded_by_manual fallback", async () => {
		const h = hooked();
		cleanups.push(() => h.close());
		await h.ready;

		// Standalone manual turn directly from screen.
		const opened = h.terminals.start({
			cols: 80,
			rows: 24,
			conversationId: "conv-manual",
		});
		expect(opened.status).toBe("running");
		await h.hook(0, { hook_event_name: "SessionStart", source: "startup" });
		await h.hook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "m1",
			prompt: "画面からの手入力タスク",
		});
		await h.hook(0, {
			hook_event_name: "Stop",
			prompt_id: "m1",
			last_assistant_message: "手入力タスク完了。",
		});

		const manualEvents = h.store.read((db) =>
			h.terminals.recentEventsInTransaction(db, "conv-manual", 10),
		);
		expect(manualEvents.map((e) => [e.kind, e.source, e.attemptId])).toEqual([
			["started", "manual", null],
			["completed", "manual", null],
		]);

		// Fallback: another UserPromptSubmit arrives while a request is started (no transcript interrupt).
		const req = await h.enqueue({
			owner: "direct",
			target: "current",
			origin: "execution",
			conversationId: "conv-manual",
			prompt: "別の自動依頼",
			exclusiveGroup: undefined,
		});
		await h.hook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "r1",
			prompt: req.prompt,
		});
		await h.hook(0, {
			hook_event_name: "UserPromptSubmit",
			prompt_id: "m2",
			prompt: "手動で上書きした指示",
		});

		expect(h.state(req.attemptId)).toBe("interrupted");
		expect(h.view(req.attemptId)!.reason).toBe("superseded_by_manual");
		const all = h.store.read((db) =>
			h.terminals.recentEventsInTransaction(db, "conv-manual", 10),
		);
		expect(
			all.slice(2).map((e) => [e.kind, e.source, e.reason, e.attemptId]),
		).toEqual([
			["started", "request", null, req.attemptId],
			["stopped", "request", "superseded_by_manual", req.attemptId],
			["steered", "manual", "manual_correction", req.attemptId],
		]);
	});

	test("idempotency, conversationStateInTransaction null/snapshot, cancelQueued reason, prune, and purge", async () => {
		const h = hooked();
		cleanups.push(() => h.close());
		await h.ready;

		// No live direct session and no events -> MUST be null (0 lines for state-text).
		expect(
			h.store.read((db) =>
				h.terminals.conversationStateInTransaction(db, "conv-empty", 5),
			),
		).toBeNull();

		// Duplicate event id ignored, insertEvent returns null on second insert.
		const inserted1 = await h.store.write((db) =>
			repository.insertEvent(db, {
				id: "dup-1",
				conversationId: "conv-x",
				terminalSessionId: "sess-1",
				terminalRun: 1,
				kind: "started",
				source: "manual",
				summary: "hello",
				createdAt: new Date(Date.now() - 40 * 24 * 3600_000).toISOString(),
			}),
		);
		const inserted2 = await h.store.write((db) =>
			repository.insertEvent(db, {
				id: "dup-1",
				conversationId: "conv-x",
				terminalSessionId: "sess-1",
				terminalRun: 1,
				kind: "started",
				source: "manual",
				summary: "hello",
				createdAt: new Date().toISOString(),
			}),
		);
		expect(inserted1).not.toBeNull();
		expect(inserted2).toBeNull();

		// eventsAfter & conversationStateInTransaction
		const fresh = await h.store.write((db) =>
			repository.insertEvent(db, {
				id: "fresh-2",
				conversationId: "conv-x",
				terminalSessionId: "sess-1",
				terminalRun: 1,
				kind: "completed",
				source: "manual",
				files: ["a.ts", "b.ts"],
				summary: "done",
				createdAt: new Date().toISOString(),
			}),
		);
		expect(fresh).not.toBeNull();
		const after = h.store.read((db) =>
			h.terminals.eventsAfterInTransaction(db, "conv-x", inserted1!.seq, 10),
		);
		expect(after.map((e) => e.id)).toEqual(["fresh-2"]);
		const snap = h.store.read((db) =>
			h.terminals.conversationStateInTransaction(db, "conv-x", 5),
		);
		expect(snap?.recentEvents.length).toBe(2);
		h.store.readSnapshot((db) => {
			let queries = 0;
			const counted = new Proxy(db, {
				get(target, key) {
					if (key === "query")
						return (sql: string) => {
							queries++;
							return target.query(sql);
						};
					return Reflect.get(target, key);
				},
			});
			const ids = [
				"conv-x",
				...Array.from({ length: 80 }, (_, i) => "idle-" + i),
			];
			const versions = h.terminals.conversationVersionsInTransaction(
				counted,
				ids,
			);
			expect(queries).toBe(1);
			expect([...versions]).toEqual([
				["conv-x", { alive: false, activity: null, seq: fresh!.seq }],
			]);
			expect(
				h.terminals.conversationVersionsInTransaction(db, ["idle-0"]).size,
			).toBe(0);
		});

		// cancelQueued custom reason
		const q = requestOf({
			owner: "direct",
			target: "current",
			origin: "execution",
			conversationId: "conv-q",
			exclusiveGroup: undefined,
		});
		await h.store.write((tx) => {
			h.terminals.enqueueInTransaction(tx, q);
			expect(
				h.terminals.cancelQueuedInTransaction(
					tx,
					q.attemptId,
					"execution_cancelled",
				),
			).toBe(true);
		});
		expect(h.view(q.attemptId)!.reason).toBe("execution_cancelled");

		// prune removes >30d dup-1 but preserves fresh-2
		await h.store.write((db) => h.terminals.pruneInTransaction(db, new Date()));
		expect(
			h.store
				.read((db) => h.terminals.recentEventsInTransaction(db, "conv-x", 10))
				.map((e) => e.id),
		).toEqual(["fresh-2"]);

		// purge deletes conversation events
		await h.store.write((db) =>
			h.terminals.purgeConversationEventsInTransaction(db, "conv-x"),
		);
		expect(
			h.store.read(
				(db) =>
					h.terminals.conversationVersionsInTransaction(db, ["conv-x"]).size,
			),
		).toBe(0);
		expect(
			h.store.read((db) =>
				h.terminals.recentEventsInTransaction(db, "conv-x", 10),
			),
		).toEqual([]);
	});
});

test("stale transcript interrupt for p1 does not interrupt p2, and restart clears stale session turn state", async () => {
	const root = mkdtempSync(join(tmpdir(), "eumenes-stale-esc-"));
	cleanups.push(() => rmSync(root, { recursive: true, force: true }));
	const h = hooked({ transcriptRoot: root, sweepMs: 3_600_000 });
	cleanups.push(() => h.close());
	await h.ready;

	const projectDir = join(root, "proj");
	mkdirSync(projectDir, { recursive: true });
	const transcriptPath = join(projectDir, "claude.jsonl");
	writeFileSync(transcriptPath, `${JSON.stringify({ type: "init" })}\n`);

	const started = h.terminals.start({
		cols: 80,
		rows: 24,
		conversationId: "conv-stale",
	});
	await h.hook(0, {
		hook_event_name: "SessionStart",
		source: "startup",
		transcript_path: transcriptPath,
	});
	await h.hook(0, {
		hook_event_name: "UserPromptSubmit",
		prompt_id: "p-old",
		prompt: "最初の指示",
	});
	// Write Esc record specifically tagged with promptId "p-old" after starting "p-new".
	await h.hook(0, {
		hook_event_name: "UserPromptSubmit",
		prompt_id: "p-new",
		prompt: "次の訂正指示",
	});
	appendFileSync(
		transcriptPath,
		`${JSON.stringify({
			type: "user",
			rowSource: "harness",
			interruptedMessageId: "msg_old",
			sessionId: h.spawned[0]!.claudeId,
			promptId: "p-old",
			message: {
				role: "user",
				content: [
					{ type: "text", text: "[Request interrupted by user for tool use]" },
				],
			},
		})}\n`,
	);
	// Send Esc keystroke: pollTranscriptInterrupt checks expectedPromptId="p-new", so it must ignore p-old's record.
	h.terminals.input(started.id, "\x1b");
	await Bun.sleep(250);
	expect(h.terminals.list().sessions[0]!.activity).toBe("working");

	await h.hook(0, {
		hook_event_name: "Stop",
		prompt_id: "p-new",
		last_assistant_message: "p-new 完了。",
	});
	expect(h.terminals.list().sessions[0]!.activity).toBe("idle");

	// Now exit and restart the session: old transcriptPath/manualFlight must not bleed into run 2.
	h.spawned[0]!.exit(0);
	await waitFor(() => h.terminals.list().sessions[0]!.status === "exited", {
		timeout: 2000,
	});
	h.terminals.restart(started.id, { cols: 80, rows: 24 });
	await h.hook(1, {
		hook_event_name: "SessionStart",
		source: "startup",
		transcript_path: transcriptPath,
	});
	await h.hook(1, {
		hook_event_name: "UserPromptSubmit",
		prompt_id: "p-run2",
		prompt: "2回目起動の独立指示",
	});
	const evs = h.store.read((db) =>
		h.terminals.recentEventsInTransaction(db, "conv-stale", 20),
	);
	const run2Start = evs.find((e) => e.promptId === "p-run2");
	expect(run2Start).toMatchObject({ kind: "started", source: "manual" });
});

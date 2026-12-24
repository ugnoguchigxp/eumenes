import { bundleFiles, createCapabilities } from "../../domains/capabilities";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import { openStore, type SqliteStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { canonicalJson, sha256Hex } from "../../infrastructure/digest";
import {
	createVoiceDialogue,
	registerVoiceDialogue,
} from "../../domains/voice-dialogue";
import type { VoiceTurn } from "../../domains/voice-dialogue/contracts";
import type { RunProgress } from "../../domains/dialogue/contracts";
import { conversationClient } from "../../../client/conversation";
import { dialogueClient } from "../../../client/dialogue";
import { voiceDialogueClient } from "../../../client/voice-dialogue";
import { Hono } from "hono";
import {
	createInference,
	dialogueInference,
	voiceInference,
} from "../../domains/inference";
import { createContinuityService } from "../../domains/continuity";
import { createQueue } from "../../domains/queue";
import { testConversationAgent } from "../../domains/voice-dialogue/test/conversation-agent.fixture";
import { createSettings } from "../../domains/settings";
import { settle, waitFor } from "../../infrastructure/wait-for";
import { consultationVoice } from "./consultation-voice";
import { test, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
	registerConversation,
} from "../../domains/conversation";
import {
	createDialogueService,
	registerDialogue,
	type DialogueService,
} from "../../domains/dialogue";
import { fixture, reply, change } from "./consultation.fixture";

test("Project classification follows the sending window's open Project artifact", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-screen-"));
	const f = await fixture(dir);
	const release = Promise.withResolvers<void>();
	const text = "案件の要望を保存したい";
	try {
		const ordinary = async (screen: typeof f.screen | null) => {
			const requestId = crypto.randomUUID();
			const input = {
				requestId,
				conversationId: "main",
				text,
				viewing: { screen },
			};
			const preflight = await f.request(
				"/api/projects/attachments/preflight",
				"POST",
				input,
			);
			expect(await preflight.json()).toEqual({ allowed: true });
			expect((await f.post(text, requestId, input.viewing)).status).toBe(202);
			expect(f.host.intake(requestId)).toBeNull();
		};
		const chess = {
			...f.screen,
			artifactRevisionId: "artifact:chess.board@1",
			sessionId: crypto.randomUUID(),
		};
		await f.request("/api/conversations/main/screen", "PUT", { screen: chess });
		await ordinary(null);
		await ordinary(chess);
		const older = crypto.randomUUID();
		await f.projects.stage(owner, {
			requestId: older,
			conversationId: "main",
			text,
		});
		expect((await f.post(text, older, { screen: null })).status).toBe(409);
		expect(f.routeCalls()).toBe(0);
		expect(
			f.conversation.get("main").messages.map((message) => message.text),
		).toEqual([text, text]);

		const document = {
			...f.screen,
			artifactRevisionId: "artifact:projects.document@2",
			sessionId: crypto.randomUUID(),
		};
		await f.request("/api/conversations/main/screen", "PUT", {
			screen: document,
		});
		f.answers.push(() => reply("案件の相談を受け付けました。"));
		const asked = await f.post(text, crypto.randomUUID(), { screen: document });
		expect(asked.status).toBe(202);
		const run = await asked.json();
		expect(await f.wait(run.id)).toMatchObject({
			status: "completed",
			projectIntake: true,
		});
		expect(f.routeCalls()).toBe(1);

		f.delayRoute(release.promise);
		const pending = f.post(text);
		await waitFor(() => f.routeCalls() === 2);
		expect(f.routeCalls()).toBe(2);
		const closed = {
			sessionId: f.screen.sessionId,
			sequence: f.screen.sequence + 1,
		};
		await f.request("/api/conversations/main/screen", "PUT", { closed });
		await ordinary(null);
		release.resolve();
		const rejected = await pending;
		expect(rejected.status).toBe(409);
		expect(await rejected.json()).toMatchObject({
			error: "project_revision_changed",
		});
		expect((await f.post(text)).status).toBe(409);
		expect(f.routeCalls()).toBe(2);
		expect(f.projects.list(owner)).toHaveLength(0);
		expect(
			f.conversation.get("main").messages.map((message) => message.text),
		).toEqual([text, text, text]);

		f.general();
		const withAttachment = {
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text: "この写真を見てください。",
			viewing: { screen: document },
		};
		const allowed = await f.request(
			"/api/projects/attachments/preflight",
			"POST",
			withAttachment,
		);
		expect(await allowed.json()).toEqual({ allowed: true });
		expect(f.routeCalls()).toBe(3);
		const submitted = await f.request("/api/runs", "POST", {
			...withAttachment,
			attachmentIds: [crypto.randomUUID()],
		});
		expect(submitted.status).toBe(202);
		expect(f.routeCalls()).toBe(3);
	} finally {
		release.resolve();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("private advice survives restart, adoption, a shared delayed plan, approval and ordinary conversation", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-through-"));
	let f = await fixture(dir);
	try {
		const replyRun = await f.send("どう進める？", (data, system) => {
			expect(data.question).toBeNull();
			expect(data.workspace).toBeUndefined();
			expect(system).toContain(
				"担当から質問が来たと言えるのは、現在の question にその質問があるときだけ",
			);
			expect(system).toContain("案件の作業先は workspace で確かめます");
			return {
				...reply("A案は採用する境界の修正。B案は非採用の色変更。"),
				kind: "propose",
				options: [
					{ text: "採用する境界の修正", conditions: [] },
					{ text: "非採用の色変更", conditions: [] },
				],
				recommended: 1,
			};
		});
		expect(replyRun.status).toBe("completed");
		expect(f.projects.list(owner)).toHaveLength(0);
		expect(f.conversation.get("main").messages).toHaveLength(0);
		expect(
			(await f.host.readDisplay(f.conversation.get("main"))).messages,
		).toHaveLength(2);
		await f.close();
		f = await fixture(dir);
		const saved = await f.send("一つ目だけ保存", (d) => ({
			...change(d, "save"),
			optionRefs: [d.sources[0]!.ref],
		}));
		expect(saved.status).toBe("completed");
		const project = f.projects.list(owner)[0]!;
		expect(project.purpose).toBe("採用する境界の修正");
		expect((await f.post("一つ目だけ保存", saved.id)).status).toBe(202);
		expect((await f.post("違う入力", saved.id)).status).toBe(409);
		const request = f.projects.turns.read(owner, saved.id)!.input.requestId;
		f.answers.push((d) => change(d, "plan"));
		const run = await (await f.post("計画してください")).json();
		for (let i = 0; i < 100 && !f.plans.length; i++) await Bun.sleep(4);
		expect(f.plans).toHaveLength(1);
		const also = f.projects.plan(
			owner,
			project.id,
			request,
			AbortSignal.timeout(3000),
		);
		const during = await f.send("今どうなった？", (d) => {
			expect(d.planning).toBeTrue();
			return reply("計画を作成中です。");
		});
		expect(during.status).toBe("completed");
		expect(f.host.get(run.id)?.status).toBe("running");
		f.pending.resolve();
		const planned = await also;
		expect((await f.wait(run.id)).status).toBe("completed");
		expect(f.plans).toHaveLength(1);
		expect(f.plans[0]).not.toContain("非採用");
		expect(f.plans[0]).not.toContain("一つ目");
		const material = f.projectStore.read((db) =>
			f.projects.workflow.material(db, {
				projectId: project.id,
				requestId: request,
				versionId: planned.version.id,
			}),
		);
		expect(material?.original.text).toBe(project.purpose);
		expect((await f.send("保留", (d) => change(d, "hold"))).status).toBe(
			"completed",
		);
		expect((await f.send("再提示", (d) => change(d, "present"))).status).toBe(
			"completed",
		);
		const approved = await f.send("この版で実装を了承します", (d) =>
			change(d, "approve"),
		);
		expect(approved.status).toBe("completed");
		expect(f.accepted).toHaveLength(1);
		await f.post("この版で実装を了承します", approved.id);
		expect(f.accepted).toHaveLength(1);
		f.general();
		await f.post("今日は何曜日？");
		expect(f.conversation.get("main").messages.map((m) => m.text)).toEqual([
			"今日は何曜日？",
		]);
		await f.projects.forget(owner, project.id);
		expect(f.host.list("main")).toHaveLength(0);
		expect((await f.post("どう進める？", replyRun.id)).status).not.toBe(202);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
test("cancellation wins over an arriving agent decision and over late plan publication", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-cancel-"));
	const f = await fixture(dir);
	try {
		const release = Promise.withResolvers<void>();
		f.answers.push(async (d) => {
			await release.promise;
			return { ...change(d, "save"), excerpts: [d.input.text] };
		});
		const run = await (await f.post("変更を保存")).json();
		expect((await f.host.cancel(run.id))?.status).toBe("cancelled");
		release.resolve();
		f.answers.push((d) => ({ ...change(d, "plan"), excerpts: [d.input.text] }));
		const second = await (await f.post("日付検索の計画")).json();
		for (let i = 0; i < 100 && !f.plans.length; i++) await Bun.sleep(4);
		expect(f.plans).toHaveLength(1);
		expect(f.projects.list(owner)).toHaveLength(1);
		expect((await f.host.cancel(second.id))?.status).toBe("cancelled");
		f.pending.resolve();
		await Bun.sleep(20);
		expect(f.host.get(second.id)?.status).toBe("cancelled");
		expect(
			f.projectStore.read((db) =>
				db.query("SELECT id FROM project_document_versions").all(),
			),
		).toHaveLength(0);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("voice fragments and joined input never reach ordinary storage and partial playback cannot adopt the second option", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-voice-"));
	const f = await fixture(dir);
	const parts = ["検索案件", "採用しない区間", "何から進めますか"];
	const rolledBack = crypto.randomUUID();
	const wav = new Uint8Array(44);
	wav.set(new TextEncoder().encode("RIFF"));
	wav.set(new TextEncoder().encode("WAVE"), 8);
	const settings = await createSettings(f.store, {
		dbPath: join(dir, "data.sqlite"),
		env: {},
	});
	const control = createInference(f.store, settings, {
		larmFactory: () => ({
			status: () => ({ state: "unconfigured", capabilities: [] }),
			connect: async () => {},
			answer: async () => {
				throw Error("general");
			},
			transcribe: async () => parts.shift()!,
			speak: async () => wav,
			close: async () => {},
		}),
	});
	const speech = voiceInference(control);
	const wrapped = consultationVoice(
		{ ...f.service, answerScreenOnly: () => false } as DialogueService,
		f.host,
		control,
	);
	const voiceStore: SqliteStore = {
		...f.store,
		write: (perform, options) =>
			f.store.write((db) => {
				const result = perform(db);
				const next = db
					.query<{ status: string }, [string]>(
						"SELECT status FROM voice_turns WHERE utterance_id = ?",
					)
					.get(rolledBack);
				if (next?.status === "input_ready") throw Error("fixture_rollback");
				return result;
			}, options),
	};
	const voice = createVoiceDialogue(
		voiceStore,
		wrapped,
		speech,
		undefined,
		undefined,
		() => true,
	);
	try {
		const session = crypto.randomUUID();
		voice.start(session, 1);
		const firstId = crypto.randomUUID();
		const id = crypto.randomUUID();
		await voice.accept(session, 1, 1, firstId, wav);
		await waitFor(() => voice.get(firstId)?.status === "input_ready");
		await voice.accept(session, 1, 2, rolledBack, wav);
		await waitFor(() => voice.get(rolledBack)?.status === "failed");
		expect(voice.get(firstId)).toMatchObject({
			status: "input_ready",
			text: "検索案件",
		});
		await voice.accept(session, 1, 3, id, wav);
		await waitFor(() => voice.get(id)?.status === "input_ready");
		expect(
			f.store.read((db) =>
				db.query("SELECT text FROM voice_turns WHERE text IS NOT NULL").all(),
			),
		).toHaveLength(0);
		expect(voice.get(id)?.text).toBe("検索案件\n何から進めますか");
		f.answers.push((d) => {
			expect(d.input.text).toBe("検索案件\n何から進めますか");
			return {
				...reply("境界を確認。次に順序を確認。"),
				kind: "propose",
				options: [
					{ text: "境界を確認", conditions: [] },
					{ text: "順序を確認", conditions: [] },
				],
			};
		});
		await voice.commit(id, voice.get(id)!.revision, { screen: f.screen });
		await waitFor(() =>
			["ready", "failed"].includes(voice.get(id)?.status ?? ""),
		);
		expect(voice.get(id)).toMatchObject({ status: "ready", error: null });
		expect(f.host.get(id)?.sourceKind).toBe("voice");
		expect(
			f.store.read((db) =>
				db.query("SELECT text FROM voice_turns WHERE text IS NOT NULL").all(),
			),
		).toHaveLength(0);
		expect(f.conversation.get("main").messages).toHaveLength(0);
		const [first, second] = voice.get(id)!.audioChunks;
		expect(first?.text).toBe("境界を確認。");
		expect(second?.text).toBe("次に順序を確認。");
		expect(voice.takeAudio(id, first!.index)).toEqual(wav);
		await voice.played(id, first!.index);
		await voice.cancel(id);
		expect(voice.takeAudio(id, second!.index)).toBeNull();
		const failed = await f.send("二つ目を保存", (d) => ({
			...change(d, "save"),
			optionRefs: [d.sources[1]!.ref],
		}));
		expect(failed.status).toBe("failed");
		expect(f.projects.list(owner)).toHaveLength(0);
	} finally {
		await voice.close();
		await control.close();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an ASR commit shows its input during thinking and streams the latest answer while a Project turn is still running", () =>
	exerciseVoiceIntake(false));
test("voice admits a complete answer without a separate decision while another project is responding", () =>
	exerciseVoiceIntake(true));
async function exerciseVoiceIntake(combined: boolean) {
	const dir = mkdtempSync(join(tmpdir(), "consultation-ordinary-voice-"));
	let intakes = 0;
	const f = await fixture(
		dir,
		combined
			? {
					conversationEntry: true,
					openingIntent: (...args) => dialogue.openingIntent(...args),
				}
			: {},
	);
	const projectReply = Promise.withResolvers<void>();
	const linking = Promise.withResolvers<void>();
	const allowLink = Promise.withResolvers<void>();
	const firstDelta = Promise.withResolvers<void>();
	const finish = Promise.withResolvers<void>();
	const lifetime = new AbortController();
	const spoken: string[] = [];
	const input = "次はどこを確認しますか";
	const first = "検索を確認しましょう。";
	const second = "終了日を含めます。";
	const wav = new Uint8Array(44);
	wav.set(new TextEncoder().encode("RIFF"));
	wav.set(new TextEncoder().encode("WAVE"), 8);
	const settings = await createSettings(f.store, {
		dbPath: join(dir, "data.sqlite"),
		env: {},
	});
	const inference = createInference(f.store, settings, {
		larmFactory: () => ({
			status: () => ({ state: "ready", capabilities: ["asr", "llm", "tts"] }),
			connect: async () => {},
			answer: async (messages) => {
				if (!combined) throw Error("expected_streaming_answer");
				expect(JSON.parse(messages.at(-1)!.content).user).toBe(input);
				intakes++;
				return JSON.stringify({ choice: "reply" });
			},
			async answerStream(messages, _signal, onDelta) {
				expect(
					messages.filter((message) => message.role === "user").at(-1)?.content,
				).toContain(input);
				await firstDelta.promise;
				onDelta(first);
				await finish.promise;
				onDelta(second);
				return first + second;
			},
			transcribe: async () => {
				throw Error("expected_streaming_asr");
			},
			async transcribeStream(source, signal) {
				while (await source.read(signal)) signal.throwIfAborted();
				return input;
			},
			speak: async (text) => {
				spoken.push(text);
				return wav;
			},
			close: async () => {},
		}),
	});
	const queue = createQueue(f.store, { pollMs: 5 });
	const dialogue: DialogueService = createDialogueService({
		store: f.store,
		conversation: f.conversation,
		conversationAgent: testConversationAgent,
		continuity: createContinuityService(),
		queue,
		larm: dialogueInference(inference),
	});
	const delayedDialogue: DialogueService = {
		...dialogue,
		async submitVoice(...args) {
			linking.resolve();
			await allowLink.promise;
			return dialogue.submitVoice(...args);
		},
	};
	const voice = createVoiceDialogue(
		f.store,
		consultationVoice(delayedDialogue, f.host, inference),
		voiceInference(inference),
		undefined,
		undefined,
		() => true,
	);
	const app = new Hono();
	registerVoiceDialogue(app, voice);
	registerDialogue(app, dialogue, f.host);
	registerConversation(app, f.conversation, f.host.readDisplay);
	const transport = {
		identity: "voice-chat",
		call: async (path: string, init?: RequestInit) => app.request(path, init),
	};
	const events = voiceDialogueClient(transport);
	const chat = dialogueClient(transport);
	const history = conversationClient(transport);
	queue.start();
	try {
		f.answers.push(async () => {
			await projectReply.promise;
			return reply("別の案件の返答です。");
		});
		const older = await (await f.post("計画について相談したい")).json();
		expect(older).toMatchObject({ status: "running", projectIntake: true });
		const sessionId = crypto.randomUUID();
		const id = crypto.randomUUID();
		const capture = { sessionId, generation: 1, sequence: 1, utteranceId: id };
		voice.start(sessionId, 1);
		expect(await voice.openCapture(capture)).not.toBeNull();
		const snapshots: VoiceTurn[] = [];
		const recognized = events.watchVoiceInput(id, lifetime.signal, (turn) =>
			snapshots.push(turn),
		);
		void recognized.catch(() => {});
		voice.appendCapture(capture, 0, new Uint8Array(640));
		voice.appendCapture(capture, 320, null);
		await recognized;
		const turn = snapshots.at(-1)!;
		expect(turn).toMatchObject({ text: input, status: "input_ready" });
		const commit = () =>
			events.voiceCommit(id, turn.revision, { screen: null });
		const sending = commit();
		void sending.catch(() => {});
		// A provider with a non-exclusive preamble can finish before submitVoice subscribes.
		if (combined) {
			firstDelta.resolve();
			finish.resolve();
		}
		await Promise.race([linking.promise, sending]);
		let duplicateResolved = false;
		const retrying = commit().then((receipt) => {
			duplicateResolved = true;
			return receipt;
		});
		void retrying.catch(() => {});
		await settle();
		expect(duplicateResolved).toBe(false);
		allowLink.resolve();
		const [accepted, duplicate] = await Promise.all([sending, retrying]);
		expect(accepted).toMatchObject({ runId: expect.any(String), text: input });
		expect(duplicate.runId).toBe(accepted.runId);
		const runId = accepted.runId!;
		if (combined)
			expect((await dialogue.waitForTerminal(runId))?.status).toBe("completed");
		expect((await history.conversation("main")).messages).toEqual([
			expect.objectContaining({ text: input, role: "user", runId }),
			...(combined
				? [
						expect.objectContaining({
							text: first + second,
							role: "assistant",
							runId,
						}),
					]
				: []),
		]);
		const runs = await chat.runs("main");
		expect(
			runs.findLast((run) =>
				(combined ? ["completed"] : ["queued", "running"]).includes(run.status),
			)?.id,
		).toBe(runId);
		const progress: RunProgress[] = [];
		const watching = chat.watchRun(runId, lifetime.signal, (value) =>
			progress.push(value),
		);
		void watching.catch(() => {});
		firstDelta.resolve();
		await waitFor(
			() => {
				const turn = voice.get(id)!;
				if (turn.status === "failed")
					throw new Error(turn.error ?? "voice_failed");
				return combined
					? turn.status === "ready"
					: turn.audioChunks.length === 1 && progress.at(-1)?.text === first;
			},
			{ timeout: 2000 },
		);
		if (!combined) {
			expect(spoken).toEqual([first]);
			expect(dialogue.get(runId)?.status).toBe("running");
			expect(progress.at(-1)).toMatchObject({ status: "running", text: first });
			expect(dialogue.answerText(runId)).toBeNull();
		}
		expect(voice.takeAudio(id, 0)).toEqual(wav);
		expect(f.routeCalls()).toBe(1);
		expect(intakes).toBe(0);
		if (combined) expect(f.host.intake(id)?.runId).toBe(runId);
		else expect(f.host.intake(id)).toBeNull();
		finish.resolve();
		await waitFor(() => voice.get(id)?.status === "ready", { timeout: 2000 });
		expect(voice.get(id)?.status).toBe("ready");
		expect(spoken).toEqual([first, second]);
		expect(dialogue.answerText(runId)).toBe(first + second);
		await watching;
		expect(progress.at(-1)).toMatchObject({
			status: "completed",
			text: first + second,
		});
	} finally {
		lifetime.abort();
		projectReply.resolve();
		allowLink.resolve();
		firstDelta.resolve();
		finish.resolve();
		await voice.close();
		await queue.close();
		await inference.close();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

test("the private reader can fetch an issued plan once, while a stop prevents writes and a lost premise rejects adoption", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-reader-"));
	const f = await fixture(dir);
	try {
		f.pending.resolve();
		const plan = await f.send("計画お願いします", (d) => ({
			...change(d, "plan"),
			excerpts: [d.input.text],
		}));
		expect(plan.status).toBe("completed");
		f.answers.push((d) => ({ read: d.version!.ref }));
		const asked = await f.send("計画を見せて", (d) => ({
			...reply("計画を開きます。"),
			basis: [d.version!.ref],
			show: d.version!.ref,
		}));
		expect(asked.status).toBe("completed");
		expect(asked.projectOpen?.kind).toBe("plan");
		await f.projects.changes.set(true);
		const advice = await f.send("相談だけ", (d) => {
			expect(d.operations).toHaveLength(0);
			return reply("まず境界を確認しましょう。");
		});
		expect(advice.status).toBe("completed");
		const saved = f.projects.turns.read(owner, plan.id)!;
		await expect(
			f.projects.plan(
				owner,
				saved.input.projectId,
				saved.input.requestId,
				AbortSignal.timeout(2000),
			),
		).rejects.toThrow("project_changes_stopped");
		await f.projects.changes.set(false);
		const proposal = await f.send("別案は？", () => ({
			...reply("案は締め日を追加です。"),
			options: [{ text: "締め日を追加", conditions: ["C1"] }],
		}));
		expect(proposal.status).toBe("completed");
		const first = f.projects.turns.read(owner, plan.id)!.input;
		await f.projects.plan(
			owner,
			first.projectId,
			first.requestId,
			AbortSignal.timeout(2000),
		);
		const attempt = await f.send("その案を要望に追加", (d) => ({
			...change(d, "save"),
			optionRefs: [d.sources[0]!.ref],
		}));
		expect(attempt.status).toBe("failed");
		await f.projects.forgetSource(
			owner,
			first.projectId,
			proposal.inputMessageId,
		);
		expect(f.projects.list(owner)).toHaveLength(0);
		expect(
			f.host.list("main").filter((r) => r.status === "completed"),
		).toHaveLength(0);
		expect(
			[f.store, f.projectStore].flatMap((storage) =>
				storage.read((db) => db.query("PRAGMA foreign_key_check").all()),
			),
		).toHaveLength(0);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
test("a private consultation can be discarded before it creates a project and cannot be replayed", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-discard-"));
	const f = await fixture(dir);
	try {
		const run = await f.send("案を考えよう", () => ({
			...reply("ここで相談を終了します。"),
			kind: "finish",
		}));
		const thread = f.projects.consultations.threads(owner, "main")[0]!;
		expect(f.projects.consultations.threads(owner, "other")).toEqual([]);
		await f.projects.consultations.discard(
			owner,
			"main",
			thread.id,
			thread.revision,
		);
		expect(f.host.list("main")).toHaveLength(0);
		expect((await f.post("案を考えよう", run.id)).status).not.toBe(202);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("existing project revisions are byte-stable after v2 seed, v4 upgrade and reseed", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-seed-"));
	const store = openStore(join(dir, "seed.sqlite"), migrations);
	try {
		const bundle = bundleFiles().find((f) => f.name === "projects.bundle.json")!
			.raw as {
			definitions: unknown[];
			bindings: unknown[];
			artifacts: unknown[];
		};
		const previous = {
			...bundle,
			definitions: bundle.definitions.slice(0, 12),
			bindings: bundle.bindings.slice(0, 2),
			artifacts: bundle.artifacts.slice(0, 3),
		};
		expect(
			sha256Hex(
				canonicalJson(previous, { keyOrder: "codeUnit", omitUndefined: true }),
			),
		).toBe("cf5c1570fe1216df9b579fbe97675a1fe1b593b391f89b6727cfa434cd504b0b");
		const caps = createCapabilities(store, new Set(["projects"]), {
			bundleHost: offlineBundleHost,
		});
		const published = () =>
			store.read(
				(db) =>
					caps
						.toolchainsInTransaction(db)
						.find((t) => t.id === "projects.manage")?.revisionId,
			);
		await store.write((db) =>
			caps.importBundleInTransaction(db, previous, offlineBundleHost()),
		);
		expect(published()).toBe("toolchain:projects.manage@2");
		await caps.seed();
		expect(published()).toBe("toolchain:projects.manage@4");
		await caps.seed();
		expect(published()).toBe("toolchain:projects.manage@4");
	} finally {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a failed route resumes once with its original id, while the legacy endpoint cannot complete it", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-retry-"));
	const f = await fixture(dir);
	try {
		const id = crypto.randomUUID();
		const text = "要望だけを保存";
		f.failRoute();
		expect((await f.post(text, id)).status).toBe(409);
		expect(f.host.intake(id)).toMatchObject({ runId: null, status: "failed" });
		expect((await f.post("別の操作", id)).status).toBe(409);
		await expect(
			f.projects.stage(owner, { requestId: id, conversationId: "main", text }),
		).rejects.toThrow("request_conflict");
		f.answers.push((d) => ({ ...change(d, "save"), excerpts: ["要望だけ"] }));
		expect((await f.post(text, id)).status).toBe(202);
		expect((await f.wait(id)).status).toBe("completed");
		expect((await f.post(text, id)).status).toBe(202);
		expect(f.projects.list(owner)).toHaveLength(1);
		expect(f.conversation.get("main").messages).toHaveLength(0);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("cancel a queued intake over HTTP before routing and reject its late decision and replay", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-queued-"));
	const f = await fixture(dir);
	const release = Promise.withResolvers<void>();
	try {
		const id = crypto.randomUUID();
		const text = "保存する前に相談";
		f.delayRoute(release.promise);
		const posted = f.post(text, id);
		for (let i = 0; i < 100 && !f.host.intake(id); i++) await Bun.sleep(2);
		expect(f.host.intake(id)).toMatchObject({ status: "queued", runId: null });
		const response = await f.app.request(
			"/api/projects/intake/" + id + "/cancel",
			{ method: "POST", headers: { Authorization: "Bearer fixture-access" } },
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ id, status: "cancelled" });
		release.resolve();
		expect((await posted).status).toBe(409);
		expect((await f.post(text, id)).status).toBe(409);
		expect(f.host.intake(id)?.status).toBe("cancelled");
		expect(f.projects.list(owner)).toHaveLength(0);
		expect(f.conversation.get("main").messages).toHaveLength(0);
	} finally {
		release.resolve();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("only ordered and delivered proposals may be adopted, and a corrected goal supersedes old options", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-goal-"));
	const f = await fixture(dir);
	try {
		const options = [
			{ text: "件数を確認", conditions: [] },
			{ text: "色を変更", conditions: [] },
		];
		const reversed = await f.send("案を比べて", () => ({
			...reply("色を変更し、件数を確認"),
			options,
		}));
		expect(reversed.status).toBe("failed");
		const proposed = await f.send("ほかの案は？", () => ({
			...reply("件数を確認するか、色を変更します。"),
			options,
			recommended: 1,
			kind: "propose",
		}));
		expect(proposed.status).toBe("completed");
		let ref = "";
		const unseen = await f.send("一つ目を保存", (d) => {
			ref = d.sources[0]!.ref;
			expect(d.sources[0]?.available).toBe(false);
			return { ...change(d, "save"), optionRefs: [ref] };
		});
		expect(unseen.status).toBe("failed");
		await f.host.readDisplay(f.conversation.get("main"));
		const corrected = await f.send("目標は再開時の気づきです", (d) => {
			expect(d.sources[0]?.available).toBe(true);
			return {
				...reply("再開時に絞り込みが分かるか確認しましょう。"),
				updates: [
					{
						kind: "goal",
						excerpt: "再開時の気づき",
						replaces: [],
						conditions: [],
					},
				],
			};
		});
		expect(corrected.status).toBe("completed");
		const stale = await f.send("元の案で", (d) => {
			expect(d.sources.map((s) => s.body)).toEqual(["再開時の気づき"]);
			return { ...change(d, "save"), optionRefs: [ref] };
		});
		expect(stale.status).toBe("failed");
		expect(f.projects.list(owner)).toHaveLength(0);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a fabricated instruction, or an earlier intake after withdrawal, grants no operation", async () => {
	const dir = mkdtempSync(join(tmpdir(), "consultation-basis-"));
	const f = await fixture(dir);
	try {
		const forged = await f.send("その機能の利点は？", (d) => ({
			...change(d, "save"),
			excerpts: ["その機能"],
			instruction: "保存して",
		}));
		expect(forged.status).toBe("failed");
		expect(f.projects.list(owner)).toHaveLength(0);
		const text = "期間解除を要望に保存して";
		const run = await f.send(text, (d) => ({
			...change(d, "save"),
			instruction: "要望に保存して",
			excerpts: ["期間解除"],
		}));
		const input = f.projects.turns.read(owner, run.id)!.input;
		await f.projects.withdraw(owner, input.projectId, input.requestId);
		expect((await f.post(text, run.id)).status).toBe(409);
		expect(f.accepted).toHaveLength(0);
		expect(f.plans).toHaveLength(0);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("ordinary requests reuse intake and bypass a project lookup still in progress", async () => {
	const dir = mkdtempSync(join(tmpdir(), "conversation-intake-"));
	const hold = Promise.withResolvers<void>();
	const projectId = crypto.randomUUID();
	const ordinaryId = crypto.randomUUID();
	const adopted: string[] = [];
	const requested: string[] = [];
	const f = await fixture(dir, {
		conversationEntry: true,
		async openingIntent(input, context) {
			expect(Object.keys(context).sort()).toEqual([
				"awaitingAnswer",
				"ongoing",
			]);
			requested.push(input.requestId);
			if (input.requestId === projectId) return { project: true };
			return {
				project: false,
				adopt(_db, run) {
					adopted.push(run.id);
				},
				discard: () => undefined,
			};
		},
	});
	try {
		f.delayRoute(hold.promise);
		f.answers.push(() => reply("対象を確認します。"));
		const project = f.post("開発案件の相談", projectId, { screen: null });
		await waitFor(() => f.routeCalls() === 1);
		const ordinary = f.post("こんにちは", ordinaryId, { screen: null });
		await waitFor(() => adopted.length === 1);
		const run = await (await ordinary).json();
		expect(run.id).toBe(adopted[0]);
		expect(f.routeCalls()).toBe(1);
		expect(f.conversation.get("main").messages.map((m) => m.text)).toEqual([
			"こんにちは",
		]);
		hold.resolve();
		const receipt = await project;
		expect(receipt.status).toBe(202);
		expect((await f.wait((await receipt.json()).id)).projectIntake).toBeTrue();
		expect(requested).toEqual([projectId, ordinaryId]);
		expect(f.conversation.get("main").messages).toHaveLength(1);
	} finally {
		hold.resolve();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});
test("cancelling before the voice run is bound aborts intake and cannot publish the input", async () => {
	const dir = mkdtempSync(join(tmpdir(), "voice-intake-"));
	const started = Promise.withResolvers<void>();
	const controller = new AbortController();
	const f = await fixture(dir, {
		conversationEntry: true,
		async openingIntent(_input, _context, signal) {
			started.resolve();
			await new Promise<void>((resolve) =>
				signal.addEventListener("abort", () => resolve(), { once: true }),
			);
			return {
				project: false,
				adopt() {
					throw new Error("late_adoption");
				},
				discard: () => undefined,
			};
		},
	});
	try {
		const id = crypto.randomUUID();
		const receipt = f.host.submit(
			{ text: "取り消す入力", requestId: id, conversationId: "main" },
			f.service.submit,
			{
				utteranceId: id,
				signal: controller.signal,
				valid() {},
				link() {},
				acceptAnswer() {},
			},
		);
		await started.promise;
		controller.abort();
		await expect(receipt).rejects.toThrow("project_intent_unavailable");
		expect(f.conversation.get("main").messages).toHaveLength(0);
		expect(f.routeCalls()).toBe(0);
		expect(f.host.get(id)).toBeNull();
	} finally {
		controller.abort();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

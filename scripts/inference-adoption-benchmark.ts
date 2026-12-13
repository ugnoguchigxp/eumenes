import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { voiceInference } from "../api/domains/inference";
import { createConversationPrewarm } from "../api/application/conversation-prewarm";
import {
	fixtureAnswer,
	textAnswerFixture,
} from "../api/domains/dialogue/test/text-answer.fixture";
import {
	createVoiceDialogue,
	migrations as voiceMigrations,
} from "../api/domains/voice-dialogue";
import { configureLogging } from "../api/infrastructure/logger";
import {
	WriterBusyError,
	type SqliteStore,
} from "../api/infrastructure/sqlite";
import { waitFor } from "../api/infrastructure/wait-for";

function measureWriter(store: SqliteStore) {
	let pending = 0;
	let running: { changed: boolean } | undefined;
	const counts = {
		submitted: 0,
		changedCommits: 0,
		noChangeCommits: 0,
		rejected: 0,
		maxPending: 0,
	};
	const waits: number[] = [];
	const stop = store.onCommit(() => {
		assert(running);
		running.changed = true;
		counts.changedCommits++;
	});
	const write: SqliteStore["write"] = (operation, options) => {
		counts.submitted++;
		pending++;
		counts.maxPending = Math.max(counts.maxPending, pending);
		const submittedAt = performance.now();
		const operationResult = { changed: false };
		return store
			.write((db) => {
				running = operationResult;
				waits.push(performance.now() - submittedAt);
				return operation(db);
			}, options)
			.then((result) => {
				if (!operationResult.changed) counts.noChangeCommits++;
				return result;
			})
			.catch((error: unknown) => {
				if (error instanceof WriterBusyError) counts.rejected++;
				throw error;
			})
			.finally(() => {
				pending--;
			});
	};
	return {
		store: { ...store, write },
		stop,
		result() {
			assert.equal(pending, 0);
			const sorted = waits.toSorted((a, b) => a - b);
			const percentile = (fraction: number) =>
				sorted[Math.ceil(sorted.length * fraction) - 1] ?? 0;
			return {
				...counts,
				waitMs: {
					p50: percentile(0.5),
					p95: percentile(0.95),
					max: percentile(1),
				},
			};
		},
	};
}

function fixtureWav() {
	const wav = new Uint8Array(48);
	wav.set(new TextEncoder().encode("RIFF"));
	wav.set(new TextEncoder().encode("WAVE"), 8);
	return wav;
}

async function playVoiceFixture(
	voice: ReturnType<typeof createVoiceDialogue>,
	turns: number,
) {
	const session = "fixture-session";
	voice.start(session, 1);
	for (let index = 0; index < turns; index++) {
		const id = crypto.randomUUID();
		await voice.accept(session, 1, index + 1, id, fixtureWav());
		await waitFor(() => voice.get(id)?.status === "input_ready");
		await voice.commit(id, voice.get(id)!.revision);
		await waitFor(() => voice.get(id)?.status === "ready");
		const chunks = voice.get(id)!.audioChunks;
		assert.equal(chunks.length, 3);
		for (const chunk of chunks) await voice.played(id, chunk.index);
		assert.equal(voice.get(id)?.status, "played");
	}
}

async function benchmark(
	workload: "text" | "pressure" | "voice" | "prewarm",
	turns: number,
) {
	const measurement: { writer?: ReturnType<typeof measureWriter> } = {};
	let pause: ReturnType<typeof Promise.withResolvers<string>> | null = null;
	let entered = false;
	const fixture = await textAnswerFixture({
		...(workload === "voice"
			? {
					migrations: [...voiceMigrations],
					voice: {
						transcribe: async () => "Fixture speech.",
						speak: async () => fixtureWav(),
					},
				}
			: {}),
		wrapStore(store) {
			measurement.writer = measureWriter(store);
			return measurement.writer.store;
		},
		async answer() {
			if (workload === "voice") return "一、二、三。";
			if (!pause) return fixtureAnswer;
			entered = true;
			return pause.promise;
		},
	});
	const writer = measurement.writer;
	assert(writer);
	const { store, dbPath, queue, dialogue } = fixture;
	const voice =
		workload === "voice"
			? createVoiceDialogue(store, dialogue, voiceInference(fixture.inference))
			: undefined;
	const prewarm =
		workload === "prewarm"
			? createConversationPrewarm({
					store,
					inference: fixture.inference,
					latestConversationIdInTransaction: () => "main",
					usesLarm: () => true,
					task: (_db, _id, task) => ({
						messages: [{ role: "user", content: task }],
					}),
				})
			: undefined;
	try {
		assert(store.maintenance);
		const sqlite = await store.maintenance((db) => {
			const autocheckpoint = db.query("PRAGMA wal_autocheckpoint").get();
			db.exec("PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE);");
			return {
				version: db.query("SELECT sqlite_version() AS version").get(),
				pageSize: db.query("PRAGMA page_size").get(),
				synchronous: db.query("PRAGMA synchronous").get(),
				autocheckpoint,
			};
		});
		queue.start();
		const submit = (index: number) =>
			fixture.submit(`Fixture message ${index}`);
		const started = performance.now();
		if (voice) {
			await playVoiceFixture(voice, turns);
		} else {
			for (let index = 0; index < turns; index++) {
				const run = await submit(index);
				const done = await dialogue.waitForTerminal(run.id, { pollMs: 2 });
				assert.equal(done?.status, "completed", done?.error ?? undefined);
				assert.equal(dialogue.answerText(run.id), fixtureAnswer);
			}
		}
		if (workload === "pressure") {
			pause = Promise.withResolvers<string>();
			const run = await submit(turns);
			await waitFor(() => entered);
			const waiting = Array.from({ length: 60 }, () =>
				writer.store.write((db) => db.query("SELECT 1").get()),
			);
			const cancellation = dialogue.cancel(run.id);
			await Promise.all(waiting);
			assert.equal((await cancellation)?.status, "cancelled");
			pause.resolve(fixtureAnswer);
			await waitFor(() => queue.get(run.jobId!)?.state === "cancelled");
			assert.equal(dialogue.answerText(run.id), null);
		}
		if (prewarm) {
			prewarm.start();
			await waitFor(() =>
				fixture.inference
					.inspectRequests()
					.some(
						(request) =>
							request.subject.startsWith("background:prewarm:") &&
							request.status === "rejected",
					),
			);
		}
		await queue.close();
		const adopted = fixture.inference
			.inspectAttempts()
			.filter(
				(attempt) => attempt.sessionRole === "main" && attempt.accepted === 1,
			);
		assert.equal(adopted.length, turns);
		const result = writer.result();
		assert.equal(
			result.submitted,
			result.changedCommits + result.noChangeCommits + result.rejected,
		);
		const walBytes = statSync(`${dbPath}-wal`).size;
		const runs = dialogue.list("main");
		assert.equal(
			runs.filter((run) => run.status === "completed").length,
			turns,
		);
		return {
			turns,
			audioChunks: voice ? turns * 3 : 0,
			cancelled: runs.filter((run) => run.status === "cancelled").length,
			...result,
			walBytes,
			totalMs: performance.now() - started,
			sqlite,
		};
	} finally {
		pause?.resolve(fixtureAnswer);
		prewarm?.close();
		await voice?.close();
		writer.stop();
		await fixture.close();
		fixture.remove();
	}
}

configureLogging({ level: "silent" });
// Use the same UUID sequence in both versions so the fixture has the same keys and index fill.
const randomUUID = crypto.randomUUID;
let id = 0;
crypto.randomUUID = () =>
	`00000000-0000-4000-8000-${(++id).toString(16).padStart(12, "0")}`;
try {
	await benchmark("text", 5);
	console.log(
		JSON.stringify({
			bun: Bun.version,
			text: await benchmark("text", 100),
			pressure: await benchmark("pressure", 10),
			voice: await benchmark("voice", 3),
			prewarm: await benchmark("prewarm", 0),
		}),
	);
} finally {
	crypto.randomUUID = randomUUID;
}

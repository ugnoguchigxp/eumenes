import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, type SqliteStore } from "../../../infrastructure/sqlite";
import { createCapabilities } from "../../capabilities";
import type { DecisionInference } from "../../inference";
import { createQueue, migrations as queueMigrations } from "../../queue";
import { createClaudeCode } from "..";
import type { Host, Observation, Runner, Work } from "../contracts";
import { migrations, read, save } from "../repository";

const initialSummary = "保存済みの進捗。";
const evidence = [{ ref: "fixture:fixed", text: "Checked the requested file" }];

function runningWork(at: number): Work {
	const request = "Check the requested file";
	const executionId = crypto.randomUUID();
	return {
		id: crypto.randomUUID(),
		source: {
			conversationId: "conversation",
			messageId: "message",
			runId: "run",
			request,
			digest: "request",
		},
		binding: "binding:claude-code.managed@1",
		request,
		references: [],
		profile: "",
		skills: [],
		deadline: at + 900_000,
		generation: 0,
		revision: 0,
		status: "waiting_child",
		summary: initialSummary,
		observedAt: at,
		memo: "",
		question: null,
		questionFromRunner: false,
		result: null,
		observation: {
			executionId,
			seq: 0,
			state: "running",
			managedExecutionStopped: false,
			lastTool: "Read",
			evidence,
		},
		knownEvidenceRefs: evidence.map(({ ref }) => ref),
		calls: 1,
		executions: 1,
		turnsReserved: 30,
		turnsUsedBeforeExecution: 0,
		maxCalls: 24,
		maxExecutions: 8,
		attemptMs: 120_000,
		decisionId: null,
		decisionMode: "work",
		progressCalls: 0,
		progressSeq: -1,
		progressAt: at,
		effect: null,
		executionId,
		previousId: null,
		answers: [],
		amendments: [],
		notice: null,
		forgotten: false,
		holdsWorkspace: true,
		stop: undefined,
		mode: "work",
		conversationSummary: "next_turn",
	};
}

async function fixture(initial: (work: Work) => void = () => {}) {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-claude-progress-"));
	const file = join(dir, "db");
	const sqlite = openStore(file, [...queueMigrations, ...migrations]);
	let writes = 0;
	let commits = 0;
	let at = Date.now();
	const now = () => at;
	const store: SqliteStore = {
		...sqlite,
		write(operation, options) {
			writes++;
			return sqlite.write(operation, options);
		},
	};
	const queue = createQueue(store, { now });
	const base = runningWork(at);
	initial(base);
	await sqlite.write((db) => save(db, base, at));
	store.onCommit(() => {
		commits++;
	});
	let observed = base.observation!;
	const runner: Runner = {
		ready: () => true,
		async inspect(executionId) {
			return { ...observed, executionId };
		},
		async start() {
			throw new Error("unexpected start");
		},
		async reply() {
			throw new Error("unexpected reply");
		},
		async stop(executionId) {
			return {
				executionId,
				seq: observed.seq + 1,
				state: "stopped",
				managedExecutionStopped: true,
			};
		},
	};
	const decisionInput = Promise.withResolvers<unknown>();
	const inference = {
		captureUserControlInTransaction: () => "request",
		executeControl: (async (_, messages) => {
			decisionInput.resolve(JSON.parse(String(messages.at(-1)?.content)));
			return {
				requestId: "request",
				attemptId: "attempt",
				value: JSON.stringify({
					decision: { action: "wait", summary: "判断後の進捗。", memo: "" },
				}),
			};
		}) satisfies NonNullable<DecisionInference["executeControl"]>,
		acceptInTransaction: () => true,
	} satisfies DecisionInference;
	let authorized = true;
	const host: Host = {
		validSourceInTransaction: () => authorized,
		validReferenceInTransaction: () => true,
		controlSourceInTransaction: () => null,
		deliverInTransaction: () => true,
		revokeInTransaction() {},
		workspace: { hold: () => true, release() {} },
	};
	const service = createClaudeCode({
		store,
		queue,
		runner,
		inference,
		now,
		capabilities: createCapabilities(store),
	});
	service.configure(host);
	return {
		base,
		now,
		store,
		service,
		queue,
		runner,
		advance(ms: number) {
			at += ms;
		},
		authorize(valid: boolean) {
			authorized = valid;
		},
		counts: () => ({ writes, commits }),
		walSize: () => statSync(`${file}-wal`).size,
		input: decisionInput.promise,
		async observe(update: Partial<Observation>) {
			observed = { ...base.observation!, ...update };
			await service.recover();
		},
		saved: (id = base.id) => store.readSnapshot((db) => read(db, id))!,
		status: () =>
			store.readSnapshot((db) =>
				service.task.controlInTransaction(
					db,
					"conversation",
					{
						workRef: base.id,
						action: "status",
						expectedRevision: base.revision,
					},
					"message",
				),
			),
		view: (id = base.id) =>
			store.readSnapshot((db) => service.task.viewInTransaction(db, id)),
		async close() {
			await service.close();
			await queue.close();
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

function pauseInspection(runner: Runner) {
	const started = Promise.withResolvers<void>();
	const observed = Promise.withResolvers<Observation>();
	runner.inspect = () => {
		started.resolve();
		return observed.promise;
	};
	return { started: started.promise, respond: observed.resolve };
}

test("100 display observations update both reads without entering the Writer", async () => {
	const f = await fixture();
	try {
		const walBefore = f.walSize();
		for (let seq = 1; seq <= 100; seq++) {
			f.advance(500);
			await f.observe({ seq, lastTool: `Read ${seq}` });
		}
		expect({ ...f.counts(), walBytes: f.walSize() - walBefore }).toEqual({
			writes: 0,
			commits: 0,
			walBytes: 0,
		});
		expect(f.saved()).toMatchObject({
			revision: f.base.revision,
			observation: { seq: 0 },
		});
		expect(f.status()).toMatchObject({
			revision: f.base.revision,
			progress: {
				summary: "Claude Code が実行中です（直近操作: Read 100）。",
				observedAt: f.now(),
			},
		});
		expect(f.view()).toEqual(f.status());
		expect(f.queue.list().items).toEqual([]);
		await f.observe({ seq: 100, lastTool: "Duplicate" });
		await f.observe({
			seq: 99,
			state: "finished",
			managedExecutionStopped: true,
		});
		await f.observe({ seq: 98, evidence: [{ ref: "stale", text: "stale" }] });
		expect(f.counts()).toEqual({ writes: 0, commits: 0 });
		expect(f.status().progress?.summary).toContain("Read 100");
		const nextEvidence = { ref: "fixture:new", text: "New evidence" };
		await f.observe({
			seq: 101,
			lastTool: "Grep",
			evidence: [...evidence, nextEvidence],
		});
		expect(f.counts()).toEqual({ writes: 1, commits: 1 });
		expect(f.saved()).toMatchObject({
			observation: { seq: 101 },
			knownEvidenceRefs: [evidence[0]!.ref, nextEvidence.ref],
		});
		const question = {
			id: crypto.randomUUID(),
			prompt: "Which file?",
			expiresAt: f.base.deadline,
			inputSchema: { type: "string" as const },
			kind: "question" as const,
		};
		await f.observe({ seq: 102, state: "waiting", question });
		expect(f.saved()).toMatchObject({
			status: "deciding",
			pendingRunnerQuestion: question,
		});
		expect(f.counts()).toEqual({ writes: 2, commits: 2 });
	} finally {
		await f.close();
	}
});

test("the progress reservation commits its observation and the decision prepares from the latest saved input", async () => {
	const f = await fixture();
	try {
		f.advance(59_999);
		await f.observe({ seq: 1, lastTool: "Read" });
		const display = f.status().progress;
		expect(f.counts()).toEqual({ writes: 0, commits: 0 });
		f.advance(1);
		await f.service.recover();
		const reserved = f.saved();
		expect(reserved).toMatchObject({
			progressAt: f.now(),
			progressSeq: 1,
			observation: { seq: 1, lastTool: "Read" },
			progressCalls: 0,
			calls: 1,
		});
		expect(f.status().progress).toEqual(display);
		expect(
			f.queue.list({ subjectRef: reserved.id }).items.map(({ id }) => id),
		).toEqual([reserved.decisionId!]);
		expect(f.counts()).toEqual({ writes: 1, commits: 1 });
		f.advance(10);
		await f.observe({ seq: 2, lastTool: "Grep" });
		expect(f.saved()).toMatchObject({
			decisionId: reserved.decisionId,
			observation: { seq: 2 },
			progressSeq: 1,
		});
		expect(f.status().progress).toMatchObject({ observedAt: f.now() });
		await f.queue.tick();
		expect(await f.input).toMatchObject({
			observation: { seq: 2, lastTool: "Grep", evidence },
			callsLeft: f.base.maxCalls - 2,
		});
		expect(f.saved()).toMatchObject({ progressCalls: 1, calls: 2 });
		expect(f.queue.list({ subjectRef: reserved.id }).items).toHaveLength(1);
	} finally {
		await f.close();
	}
});

test("a rollback preserves display progress and a late inspection cannot undo a committed cancellation", async () => {
	const f = await fixture();
	try {
		await f.observe({ seq: 1, lastTool: "Read current" });
		const before = f.status();
		const cancel = (
			db: Parameters<typeof f.service.task.controlInTransaction>[0],
			expectedRevision = before.revision,
		) =>
			f.service.task.controlInTransaction(
				db,
				"conversation",
				{
					workRef: f.base.id,
					action: "cancel",
					expectedRevision,
				},
				"message",
			);
		await expect(
			f.store.write((db) => {
				expect(cancel(db).status).toBe("stopping");
				throw new Error("rollback");
			}),
		).rejects.toThrow("rollback");
		expect(f.status()).toEqual(before);
		await f.store.write((db) => {
			db.run("SAVEPOINT cancel_work");
			expect(cancel(db).status).toBe("stopping");
			expect(
				f.service.task.viewInTransaction(db, f.base.id)?.progress,
			).not.toEqual(before.progress);
			db.run("ROLLBACK TO cancel_work");
			db.run("RELEASE cancel_work");
			expect(f.service.task.viewInTransaction(db, f.base.id)).toEqual(before);
		});
		const inspection = pauseInspection(f.runner);
		const inFlight = f.service.recover();
		await inspection.started;
		try {
			expect(await f.store.write((db) => cancel(db))).toMatchObject({
				status: "stopping",
			});
		} finally {
			inspection.respond({ ...f.base.observation!, seq: 2, lastTool: "Late" });
			await inFlight;
		}
		expect(f.saved()).toMatchObject({
			status: "stopping",
			generation: 1,
			observation: { seq: 0 },
		});
		await expect(
			f.store.write((db) => cancel(db, before.revision)),
		).rejects.toThrow("execution_revision_conflict");
		await f.service.recover();
		expect(f.status()).toMatchObject({
			status: "cancelled",
			stop: "confirmed",
		});
	} finally {
		await f.close();
	}
});

test("authority loss hides cached progress and rejects an in-flight inspection before close", async () => {
	const f = await fixture();
	try {
		f.advance(500);
		await f.observe({ seq: 1, lastTool: "Visible" });
		const latest = f.status().progress;
		expect(latest?.summary).toContain("Visible");
		const inspection = pauseInspection(f.runner);
		const inFlight = f.service.recover();
		await inspection.started;
		try {
			f.authorize(false);
			expect(f.status().progress?.summary).toBe(initialSummary);
		} finally {
			inspection.respond({ ...f.base.observation!, seq: 2, lastTool: "Late" });
			await inFlight;
		}
		f.authorize(true);
		expect(f.status().progress).toEqual(latest);
		await f.service.close();
		expect(f.status().progress?.summary).toBe(initialSummary);
		expect(f.counts()).toEqual({ writes: 0, commits: 0 });
	} finally {
		await f.close();
	}
});

test("an older row backfills evidence and cache capacity is reclaimed even after the last pending row leaves", async () => {
	const f = await fixture((work) => {
		delete work.knownEvidenceRefs;
	});
	try {
		await f.observe({ seq: 1, lastTool: "Backfill" });
		expect(f.saved()).toMatchObject({
			knownEvidenceRefs: [evidence[0]!.ref],
			observation: { seq: 1 },
		});
		const others = await f.store.write((db) =>
			Array.from({ length: 128 }, (_, index) => {
				const work = runningWork(f.now());
				save(db, work, f.now() + index + 1);
				return work;
			}),
		);
		const before = f.counts();
		await f.observe({ seq: 2, lastTool: "Capacity" });
		expect(f.counts()).toEqual({
			writes: before.writes + 1,
			commits: before.commits + 1,
		});
		expect(f.saved(others.at(-1)!.id).observation?.seq).toBe(2);
		expect(f.saved(others[0]!.id).observation?.seq).toBe(0);
		expect(f.view(others[0]!.id)?.progress?.summary).toContain("Capacity");
		await f.store.write((db) => {
			for (const { id } of [f.base, ...others]) {
				const work = read(db, id)!;
				work.status = "completed";
				save(db, work, f.now());
			}
		});
		await f.service.recover();
		const replacement = runningWork(f.now());
		await f.store.write((db) => save(db, replacement, f.now()));
		const after = f.counts();
		await f.observe({ seq: 3, lastTool: "Reclaimed" });
		expect(f.counts()).toEqual(after);
		expect(f.view(replacement.id)?.progress?.summary).toContain("Reclaimed");
		f.advance(900_000);
		expect(f.view(replacement.id)?.progress?.summary).toBe(initialSummary);
	} finally {
		await f.close();
	}
});

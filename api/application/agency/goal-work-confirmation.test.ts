import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goalStepSchema } from "eumenes-agency/agenda";
import {
	createGoalStore,
	goalMigrations,
	type GoalAttempt,
	type GoalObservation,
} from "eumenes-agency/agenda/runtime";
import {
	createConversationService,
	migrations as conversationMigrations,
} from "../../domains/conversation";
import {
	createGoalsService,
	migrations as goalsMigrations,
} from "../../domains/goals";
import {
	createQueue,
	migrations as queueMigrations,
} from "../../domains/queue";
import { openStore } from "../../infrastructure/sqlite";
import { waitFor } from "../../infrastructure/wait-for";
import { cycleOf } from "./goal-deliberation";
import { createGoalReplyWork } from "./goal-permission";
import { createGoalPolicyConfiguration } from "./goal-policy-configuration";
import { createGoalProgress, type GoalOwnerPort } from "./goal-progress";
import { thoughtLimitReached } from "./goal-thought-budget";
import { reportSpeech } from "./goal-report.fixture";
import { createGoalWork } from "./goal-work";
import {
	isWorkQuestion,
	workDeclined,
	type WorkDecision,
} from "./goal-work-confirmation";
import { createGoalWorkspaceRegistry } from "./goal-workspaces";

const access = { principal: "owner", scopeKeys: ["work"] };
const signal = () => new AbortController().signal;
const order = ["edit", "research"];
const pipelineRequest =
	"資料を調べ、値を実装し、既存テストで確認する目標を登録してください。";
const check = {
	ref: "fixture-check",
	description: "既存テストで仕様を確認",
	criterionIds: ["root"],
};

function checkoutPipeline(dir: string) {
	const source = join(dir, "value.ts");
	const spec = join(dir, "requirement.txt");
	const tests = join(dir, "value.test.ts");
	const originalTests = [
		'import { expect, test } from "bun:test";',
		'import { value } from "./value";',
		'test("matches the recorded requirement", () => expect(value).toBe(42));',
	].join("\n");
	writeFileSync(spec, "42");
	writeFileSync(source, "export const value = 0;\n");
	writeFileSync(tests, originalTests);
	let observed: string | null = null;
	const runs: (number | null)[] = [];
	const runTests = (signal?: AbortSignal) =>
		Bun.spawnSync(
			[process.execPath, "--no-env-file", "test", "./value.test.ts"],
			{
				cwd: dir,
				signal,
				stderr: "pipe",
				stdout: "pipe",
			},
		).exitCode;
	return {
		runs,
		runTests,
		read: () => readFileSync(source, "utf8"),
		checkedTestFile: () => readFileSync(tests, "utf8") === originalTests,
		execute(attempt: GoalAttempt) {
			if (attempt.operationRef === "research") {
				observed = readFileSync(spec, "utf8").trim();
				return `要件ファイルを読み取り、期待値は ${observed}。`;
			}
			if (observed === null) throw new Error("fixture_spec_not_read");
			writeFileSync(source, `export const value = ${Number(observed)};\n`);
			return "value.ts を変更した。";
		},
		async verify(signal: AbortSignal) {
			const version = this.read();
			const exitCode = runTests(signal);
			runs.push(exitCode);
			return [
				{
					checkRef: check.ref,
					criterionId: "root",
					passed:
						exitCode === 0 && version === this.read() && this.checkedTestFile(),
					evidence: {
						ref: "fixture-proof",
						version,
						digest: Bun.hash(version).toString(),
						summary: "既存テストの終了コード " + exitCode,
					},
				},
			];
		},
	};
}

function fixture(initialMode: "automatic" | "confirm", through = false) {
	const dir = mkdtempSync(join(tmpdir(), "goal-work-confirmation-"));
	const pipeline = through ? checkoutPipeline(dir) : null;
	const workOrder = pipeline ? ["research", "edit"] : order;
	const workspaces = createGoalWorkspaceRegistry(undefined);
	const starts: GoalAttempt[] = [];
	// The runner is independent of the scheduler and keeps its acceptance receipts across a restart.
	const receipts = new Map<string, GoalObservation>();
	let now = 20;
	let mode = initialMode;
	let editAvailable = true;
	let editReady = true;
	let idleUntil: number | null = null;
	let plans = 0;
	const observation = (
		attempt: GoalAttempt,
		outcome: "running" | "succeeded",
		result?: string,
	): GoalObservation => ({
		producer: attempt.owner,
		ref: attempt.dispatchId,
		version: outcome === "running" ? "1" : "2",
		digest: outcome,
		attempt: {
			id: attempt.id,
			dispatchId: attempt.dispatchId,
			ownerWorkId: attempt.dispatchId,
			ownerRevision: outcome === "running" ? 1 : 2,
			outcome,
			observed: result ?? outcome,
			resultRef: result ? attempt.dispatchId + ":result" : null,
		},
	});
	const worker: GoalOwnerPort = {
		startInTransaction(_db, _row, attempt) {
			starts.push(attempt);
			const accepted = observation(attempt, "running");
			receipts.set(attempt.dispatchId, accepted);
			return { status: "known", observation: accepted };
		},
		lookupInTransaction(_db, _row, attempt) {
			const saved = receipts.get(attempt.dispatchId);
			return saved
				? { status: "known", observation: saved }
				: { status: "absent" };
		},
		cancelInTransaction: () => true,
		wake() {},
	};
	const bindings = [
		{ ref: "edit", effect: "write" as const, workspace: "checkout" },
		{ ref: "research", effect: "read" as const, workspace: "web-note" },
	];
	function open() {
		const store = openStore(join(dir, "goal.sqlite"), [
			...conversationMigrations,
			...goalsMigrations,
			...goalMigrations,
			...queueMigrations,
		]);
		const goals = createGoalStore(
			store,
			createGoalsService(() => new Date(now).toISOString()),
		);
		const conversation = createConversationService(store);
		const queue = createQueue(store, { now: () => now });
		const reconcileConfiguration = createGoalPolicyConfiguration({
			goals,
			workspaces,
			binding: () => null,
			available: () => false,
			inferenceConfiguration: () => mode,
			ordinary: {
				available: () => editReady,
				policy: () =>
					editAvailable
						? {
								policyKey: "checkout",
								policyGeneration: "checkout-1",
								toolchainRevisionId: "edit-1",
								workspace: "checkout",
								impact: "workspace",
								scope: {
									version: 2,
									workspaceRef: "checkout",
									basis: { kind: "policy", revision: "edit-1" },
									readablePaths: [],
									writablePaths: [],
									checks: [],
									expiresAtMs: null,
								},
							}
						: null,
			},
			webPolicy: () => ({
				toolchainRevisionId: "web-1",
				bindingRevisionId: "research-1",
				workspace: "web-note",
				impact: "read",
				scope: {
					version: 1,
					workspaceRef: "web-note",
					basis: { kind: "policy", revision: "web-1" },
					baselineCommit: "research-1",
					readablePaths: [],
					writablePaths: [],
					checks: [],
					expiresAtMs: null,
				},
			}),
		});
		const progress = createGoalProgress({
			store,
			goals,
			queue,
			reconcileConfiguration,
			enabled: () => true,
			workMode: () => mode,
			nowMs: () => now,
			idleUntil: () => idleUntil,
			sourcesCurrent: (db, _row, refs) =>
				refs.every(
					(ref) =>
						conversation.sourceInTransaction(db, ref).state === "available",
				),
			llm: () => ({
				async complete() {
					throw new Error("fixture_llm_unused");
				},
			}),
			owners: { edit: worker, research: worker },
			...(pipeline && {
				verify: () => (signal) => pipeline.verify(signal),
				verificationCurrent: (_db, _row, results) =>
					results.every(({ evidence }) => evidence.version === pipeline.read()),
			}),
			surface: (_db, _row, permit) => ({
				watches: [],
				checks: pipeline && permit?.workspace === "checkout" ? [check] : [],
				...(pipeline && { verifyAfter: ["edit"] }),
				capabilities: bindings
					.filter(
						({ ref, workspace }) =>
							workspace === permit?.workspace && (ref !== "edit" || editReady),
					)
					.map(({ ref, effect, workspace }) => ({
						ref,
						effect,
						owner: ref,
						bindingRevisionId: ref + "-1",
						description: workspace,
						allowedScope: workspace,
					})),
			}),
			async deliberate({ snapshot, cycle }) {
				const { context, capabilities } = snapshot;
				if (context.verificationRequired) {
					return {
						kind: "step",
						planned: null,
						step: {
							kind: "verify",
							contextId: context.contextId,
							progressVersion: context.progressVersion,
							criterionIds: ["root"],
							reason: "変更後の独立検査",
							review: null,
							checks: [
								{ criterionId: "root", checkRef: check.ref, evidenceRefs: [] },
							],
						},
					};
				}
				const chosen = workOrder
					.flatMap((operation) =>
						capabilities.filter(({ owner }) => owner === operation),
					)
					.find(
						({ ref }) =>
							!context.attempts.some(
								({ capabilityRef }) => ref === capabilityRef,
							),
					);
				if (!chosen)
					return {
						kind: "pause",
						reason: thoughtLimitReached,
						cycle: { ...cycle, thoughts: 4, reason: "資料の更新待ち" },
					};
				plans++;
				return {
					kind: "step",
					planned: null,
					step: goalStepSchema.parse({
						contextId: context.contextId,
						progressVersion: context.progressVersion,
						kind: "act",
						criterionIds: ["root"],
						evidenceRefs: [],
						reason: "目標に必要な作業",
						review: null,
						capabilityRef: chosen.ref,
						request: chosen.owner,
						expectedObservation: "作業結果",
					}),
				};
			},
		});
		const reply = createGoalReplyWork({
			store,
			goals,
			progress,
			conversation,
			access,
			scopeKey: "work",
			workspaces,
			reconcileConfiguration,
			binding: () => null,
			blocked: () => false,
			nowMs: () => now,
		});
		const work = createGoalWork({
			store,
			goals,
			conversation,
			reply,
			confirm: reply.confirm,
			blocked: () => false,
		});
		return { store, goals, queue, progress, conversation, reply, work };
	}
	let runtime = open();
	const say = async (text: string) => {
		const id = crypto.randomUUID();
		await runtime.store.write((db) =>
			runtime.conversation.appendInTransaction(db, {
				id,
				text,
				conversationId: "chat",
				role: "user",
				createdAt: new Date(now).toISOString(),
				runId: null,
			}),
		);
		return { id, text };
	};
	const state = () =>
		runtime.store.read((db) => runtime.goals.progressRowsInTransaction(db)[0]!);
	const view = () =>
		runtime.store.read((db) => runtime.work.viewsInTransaction(db)[0]!);
	const close = async () => {
		runtime.progress.close();
		await runtime.queue.close(1000);
		await runtime.store.close();
	};
	return {
		get runtime() {
			return runtime;
		},
		starts,
		pipeline,
		plans: () => plans,
		state,
		view,
		say,
		async register() {
			const user = await say(
				pipeline
					? pipelineRequest
					: "設定を更新し、公開資料も調べる目標を登録してください。",
			);
			await runtime.reply("chat").register(
				{
					slot: 1,
					desiredState: pipeline
						? "資料を調べ、値を実装し、既存テストで確認する"
						: "設定の更新と公開情報の調査",
					priority: null,
					quote: user.text,
				},
				user,
				signal(),
			);
		},
		until: (condition: () => boolean) =>
			waitFor(async () => {
				await runtime.queue.tick();
				return condition();
			}),
		async decide(decision: WorkDecision, shown = view()) {
			const user = await say(
				decision === "approve"
					? "提示された範囲で進めてください。"
					: "着手は見送ります。",
			);
			return runtime.work.control({
				conversationId: "chat",
				view: shown,
				action: decision,
				text: user.text,
				messageId: user.id,
				signal: signal(),
			});
		},
		async finish(attempt: GoalAttempt) {
			const result = observation(
				attempt,
				"succeeded",
				pipeline?.execute(attempt),
			);
			receipts.set(attempt.dispatchId, result);
			if (pipeline) {
				await close();
				now += 5000;
				const child = Bun.spawnSync(
					[
						process.execPath,
						"--no-env-file",
						join(import.meta.dir, "goal-restart.fixture.ts"),
						dir,
						String(now),
					],
					{
						stdin: Buffer.from(JSON.stringify(result)),
						stdout: "pipe",
						stderr: "pipe",
						timeout: 6000,
					},
				);
				runtime = open();
				expect(child.exitCode).toBe(0);
				expect(JSON.parse(child.stdout.toString())).toEqual({
					starts: 0,
					lookups: 1,
					phase: "ready",
					work: null,
				});
				await runtime.queue.recover();
				await runtime.progress.recover();
				return;
			}
			await runtime.store.write((db) =>
				runtime.progress.notifyWorkInTransaction(db, state(), result),
			);
		},
		async reopen() {
			await close();
			runtime = open();
			await runtime.queue.recover();
			await runtime.progress.recover();
		},
		blockNewThinking() {
			idleUntil = now + 60_000;
		},
		allowThinking() {
			idleUntil = null;
		},
		advanceTime() {
			now += 900_000;
		},
		async setMode(value: typeof mode) {
			mode = value;
			await runtime.store.write(
				runtime.progress.configurationChangedInTransaction,
			);
		},
		async loseCheckout() {
			editAvailable = false;
			await runtime.store.write(
				runtime.progress.configurationChangedInTransaction,
			);
		},
		async restoreCheckout() {
			editAvailable = true;
			await runtime.store.write(
				runtime.progress.configurationChangedInTransaction,
			);
		},
		async setWorkerReady(ready: boolean) {
			editReady = ready;
			await runtime.store.write(
				runtime.progress.configurationChangedInTransaction,
			);
		},
		async close() {
			await close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

test("automatic mode runs permitted implementation and research without a question, then parks at the thought limit", async () => {
	const f = fixture("automatic");
	try {
		await f.register();
		for (const [i, operation] of order.entries()) {
			await f.until(
				() => f.starts.length === i + 1 && f.state().phase === "observing",
			);
			expect(f.starts[i]?.operationRef).toBe(operation);
			await f.finish(f.starts[i]!);
		}
		await f.until(() => f.state().state.problem === thoughtLimitReached);
		expect(f.state()).toMatchObject({
			phase: "waiting",
			dueAtMs: null,
			state: { questions: [] },
		});
		expect(f.view().progress).toContain("資料の更新待ち");
		await f.reopen();
		expect(f.state()).toMatchObject({
			phase: "waiting",
			jobId: null,
			state: { questions: [] },
		});
		const waiting = f.state();
		const { store, progress } = f.runtime;
		const adopted = await store.write((db) =>
			progress.notifyDocumentInTransaction(
				db,
				waiting,
				access,
				{
					producer: "goal-configuration",
					ref: "new-material",
					version: "1",
					digest: "new-material-v1",
					evidence: [
						{
							ref: "new-material",
							version: "1",
							digest: "new-material-v1",
							summary: "新しい資料",
						},
					],
				},
				() => true,
			),
		);
		expect(adopted).toBe("applied");
		expect(f.state()).toMatchObject({
			phase: "ready",
			state: { questions: [], problem: null },
		});
		expect(cycleOf(f.state()).thoughts).toBe(0);
	} finally {
		await f.close();
	}
});

test("one confirmation covers the offered work and survives restart before dispatch and after receipt", async () => {
	const f = fixture("confirm");
	try {
		await f.register();
		await f.until(() => f.state().phase === "needs_user");
		const question = f.view().question;
		expect(question).toMatchObject({ confirmation: true });
		expect(f.starts).toHaveLength(0);
		await f.reopen();
		expect(f.view().question).toEqual(question);
		expect(f.state().state.questions).toHaveLength(1);
		const approval = f.view();
		const user = await f.say("この目標の着手を承認します。");
		const control = {
			conversationId: "chat",
			view: approval,
			text: user.text,
			messageId: user.id,
			signal: signal(),
		};
		await expect(
			f.runtime.work.control({ ...control, action: "answer" }),
		).rejects.toThrow("goal_work_decision_required");
		await f.runtime.work.control({ ...control, action: "approve" });
		await f.runtime.work.control({ ...control, action: "approve" });
		expect(f.starts).toHaveLength(0);
		f.blockNewThinking();
		await f.reopen();
		await f.until(() => f.state().phase === "observing");
		const edit = f.starts[0]!;
		expect(edit.operationRef).toBe("edit");
		expect(f.plans()).toBe(1);
		expect(f.view().question).toBeNull();
		await f.reopen();
		f.advanceTime();
		await f.until(() => f.state().dueAtMs! > 900_020);
		expect(f.starts).toEqual([edit]);
		f.allowThinking();
		await f.finish(edit);
		await f.until(
			() => f.starts.length === 2 && f.state().phase === "observing",
		);
		expect(f.starts[1]?.operationRef).toBe("research");
		expect(f.view().question).toBeNull();
		const questions = f.state().state.questions.filter(isWorkQuestion);
		expect(questions).toHaveLength(1);
		expect(questions[0]).toMatchObject({
			answeredBy: user.id,
			workConfirmation: { decision: "approve", proposed: null },
		});
	} finally {
		await f.close();
	}
});

test("decline stays parked and a permission removed after approval prevents that work on restart", async () => {
	const declined = fixture("confirm");
	const revoked = fixture("confirm");
	try {
		await declined.register();
		await declined.until(() => declined.state().phase === "needs_user");
		await declined.decide("decline");
		await declined.reopen();
		expect(declined.state()).toMatchObject({
			phase: "waiting",
			dueAtMs: null,
			state: { problem: workDeclined },
		});
		expect(declined.starts).toHaveLength(0);
		expect(declined.view().question).toBeNull();
		await revoked.register();
		await revoked.until(() => revoked.state().phase === "needs_user");
		await revoked.decide("approve");
		await revoked.loseCheckout();
		await revoked.reopen();
		await revoked.until(() => revoked.starts.length === 1);
		expect(revoked.starts[0]?.operationRef).toBe("research");
		expect(revoked.view().question).toBeNull();
	} finally {
		await Promise.all([declined.close(), revoked.close()]);
	}
});

test("switching to automatic closes the pending confirmation and starts the saved step", async () => {
	const f = fixture("confirm");
	try {
		await f.register();
		await f.until(() => f.state().phase === "needs_user");
		const shown = f.view();
		await f.setMode("automatic");
		await f.until(() => f.starts.length === 1);
		expect(f.starts[0]?.operationRef).toBe("edit");
		expect(f.plans()).toBe(1);
		expect(f.view().question).toBeNull();
		await expect(f.decide("approve", shown)).rejects.toThrow(
			"goal_question_not_current",
		);
	} finally {
		await f.close();
	}
});

test("recovery keeps the approved step while its runner is unavailable, even when the same policy was reissued", async () => {
	const f = fixture("confirm");
	try {
		await f.register();
		await f.until(() => f.state().phase === "needs_user");
		await f.decide("approve");
		await f.loseCheckout();
		await f.restoreCheckout();
		await f.setWorkerReady(false);
		f.blockNewThinking();
		await f.reopen();
		await f.until(() => f.state().phase === "waiting");
		expect(f.starts).toHaveLength(0);
		expect(f.view().question).toBeNull();
		await f.setWorkerReady(true);
		await f.until(() => f.starts.length === 1);
		expect(f.starts[0]?.operationRef).toBe("edit");
		expect(f.plans()).toBe(1);
		expect(f.state().state.questions.filter(isWorkQuestion)).toHaveLength(1);
	} finally {
		await f.close();
	}
});

for (const mode of ["automatic", "confirm"] as const) {
	test(`${mode} takes one goal through research, implementation and a real test across restarts`, async () => {
		const f = fixture(mode, true);
		try {
			const pipeline = f.pipeline!;
			expect(pipeline.runTests()).toBe(1);
			await f.register();
			if (mode === "confirm") {
				await f.until(() => f.state().phase === "needs_user");
				expect(f.view().question).toMatchObject({ confirmation: true });
				expect(f.starts).toHaveLength(0);
				await f.decide("approve");
			}
			await f.reopen();
			for (const [index, operation] of ["research", "edit"].entries()) {
				await f.until(
					() =>
						f.starts.length === index + 1 && f.state().phase === "observing",
				);
				expect(f.view().question).toBeNull();
				const attempt = f.starts[index]!;
				expect(attempt.operationRef).toBe(operation);
				await f.reopen();
				f.advanceTime();
				await f.until(
					() =>
						f.state().dueAtMs !== null &&
						f.state().dueAtMs! > 900_000 * (index + 1),
				);
				expect(f.starts).toHaveLength(index + 1);
				await f.finish(attempt);
			}
			await f.until(() => f.state().phase === "completed");
			await f.reopen();
			await f.runtime.queue.tick();
			expect(f.starts.map(({ operationRef }) => operationRef)).toEqual([
				"research",
				"edit",
			]);
			expect(new Set(f.starts.map(({ dispatchId }) => dispatchId)).size).toBe(
				2,
			);
			expect(f.state().state.questions).toHaveLength(
				mode === "confirm" ? 1 : 0,
			);
			expect(f.view().question).toBeNull();
			expect(pipeline.read()).toBe("export const value = 42;\n");
			expect(pipeline.runs).toEqual([0]);
			expect(pipeline.checkedTestFile()).toBe(true);
			expect(f.state().state.criteria[0]).toMatchObject({
				status: "passed",
				evidenceRefs: ["fixture-proof"],
			});
			const before = f.view();
			const speech = reportSpeech(f.runtime, f.runtime.work, before);
			expect(await speech.send()).toBe("appended");
			await f.reopen();
			await expect(
				reportSpeech(f.runtime, f.runtime.work, before, speech.note).send(
					{},
					"reissued",
				),
			).rejects.toThrow("agency_origin_stale");
			const messages = f.runtime.conversation.get("chat").messages;
			expect(messages.filter((m) => m.role === "user")).toHaveLength(
				mode === "confirm" ? 2 : 1,
			);
			expect(
				messages.filter((m) => m.role === "assistant").map((m) => m.id),
			).toEqual([speech.messageId]);
			expect(f.starts).toHaveLength(2);
		} finally {
			await f.close();
		}
	});
}

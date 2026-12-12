import { z } from "zod";
import type { LlmRequest } from "eumenes-agency";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGoalStore, goalMigrations } from "eumenes-agency/agenda/runtime";
import { createLedger, thoughtPlanMigrations } from "eumenes-thought-plan";
import {
	createGoalsService,
	migrations as goalsMigrations,
} from "../../domains/goals";
import {
	createInference,
	migrations as inferenceMigrations,
} from "../../domains/inference";
import {
	createSettings,
	migrations as settingsMigrations,
} from "../../domains/settings";
import {
	createQueue,
	migrations as queueMigrations,
	type HandlerDefinition,
} from "../../domains/queue";
import {
	openStore,
	WriterBusyError,
	type SqliteStore,
} from "../../infrastructure/sqlite";
import { waitFor } from "../../infrastructure/wait-for";
import { createAgencyLlmPort } from "./llm-port";
import { createGoalProgress, type GoalProgressPorts } from "./goal-progress";
import { access, original, source, watch } from "./goal-progress.fixture";
import { createIdleWatch } from "./registered-goals";
import { createGoalDesignDocuments } from "./goal-design-documents";
import type { GoalProof } from "./goal-adoption";

export const adoptionMigrations = [
	...settingsMigrations,
	...inferenceMigrations,
	...goalsMigrations,
	...goalMigrations,
	...queueMigrations,
	...thoughtPlanMigrations,
];

export type Fault =
	| "corrected"
	| "changed_quote"
	| "missing_quote"
	| "invalid_quote"
	| "speech"
	| "expired"
	| "revision"
	| "withdrawal"
	| "revocation"
	| "source"
	| "stop"
	| "settings"
	| "savepoint"
	| "outer";
type Phase = "decide" | "design" | "verify";
const answers = [
	{ done: [], learned: [], failures: [] },
	{
		criteria: [{ id: "root", state: "likely", basis: "検査は未実施" }],
		decision: "wait",
		reason: "資料の受取待ち",
		waitRef: watch.ref,
		question: null,
		missing: null,
		questionNeed: null,
		resolvedQuestionRefs: [],
	},
];
const design = {
	status: "ready",
	title: "資料を確認する",
	summary: "指定された結果を確認する",
	markdown: "## 検査\n資料を検査する",
	sources: [],
	missing: null,
	criteria: [{ sourceQuote: original, text: "検査結果が一致する" }],
};

/** Real queue, progress store, thought plan, inference and settings. The only model is an in-memory stub. */
export async function adoptionFixture(phase: Phase, fault?: Fault) {
	const dir = mkdtempSync(join(tmpdir(), "goal-adoption-"));
	const dbPath = join(dir, "case.db");
	const dbStore = openStore(dbPath, adoptionMigrations);
	let submissions = 0;
	let commits = 0;
	let rollback = false;
	const store: SqliteStore = {
		...dbStore,
		write(fn, options) {
			submissions++;
			return dbStore.write((db) => {
				const value = fn(db);
				if (rollback) {
					rollback = false;
					throw new WriterBusyError();
				}
				return value;
			}, options);
		},
	};
	store.onCommit(() => commits++);
	const settings = await createSettings(store, { dbPath, env: {} });
	let calls = 0;
	let words: string | null = original;
	const designAnswer = (index: number) => {
		if (fault === "invalid_quote" || (index === 0 && fault === "corrected"))
			return {
				...design,
				criteria: [
					{ sourceQuote: "引用元にない箇所", text: "検査結果が一致する" },
				],
			};
		return design;
	};
	const inference = createInference(store, settings, {
		fetch: (async () => {
			throw new Error("fixture_no_network");
		}) as unknown as typeof fetch,
		larmFactory: () => ({
			status: () => ({ state: "unconfigured", capabilities: [] }),
			connect: async () => {},
			answer: async () => {
				const index = calls++;
				return JSON.stringify(
					phase === "decide"
						? answers[index]
						: phase === "design"
							? designAnswer(index)
							: { passed: true },
				);
			},
			speak: async () => {
				throw new Error("fixture_no_audio");
			},
			transcribe: async () => {
				throw new Error("fixture_no_audio");
			},
			close: async () => {},
		}),
	});
	const goals = createGoalStore(
		store,
		createGoalsService(() => new Date(0).toISOString()),
	);
	const queue = createQueue(store, { now: () => 20 });
	const accepted = () =>
		inference.usage().filter(({ accepted }) => accepted === 1).length;
	const read = () =>
		store.read((db) => goals.progressRowsInTransaction(db)[0]!);
	const proof = () =>
		(read().state as { adoptions?: Partial<Record<Phase, GoalProof>> })
			.adoptions?.[phase];
	let sourceVersion = 1;
	let speak = () => {};
	const idle = createIdleWatch(
		undefined,
		() => 20,
		(fn) => {
			speak = fn;
			return () => {};
		},
	);
	let before = -1;
	let settlements = 0;
	let rolledBack = 0;
	let verified = 0;
	const llm: GoalProgressPorts["llm"] = (generation, pending) =>
		createAgencyLlmPort({
			store,
			inference,
			pending,
			next: () => ({
				decisionId: crypto.randomUUID(),
				generation,
				independent: true,
			}),
			nowMs: () => Date.now() - (fault === "expired" ? 299_500 : 0),
		});
	const designs = createGoalDesignDocuments({
		goals,
		llm,
		generated: {
			configureOwner() {},
			startInTransaction() {
				throw new Error("fixture_unused");
			},
			originalInTransaction: () => null,
		},
		sourceText: () => words,
	});
	const progress = createGoalProgress({
		store,
		goals,
		inference,
		llm,
		enabled: () => true,
		owners: {},
		nowMs: () => 20,
		thoughtLedger: createLedger(store),
		foregroundGeneration: idle.generation,
		deliberate: idle.deliberate,
		captureSources: (_db, refs) => ({
			complete: true,
			sources: refs.map((ref) => ref + "@" + sourceVersion),
		}),
		sourcesCurrent: (_db, _row, refs) =>
			refs.every(
				(ref) => !ref.includes("@") || ref.endsWith("@" + sourceVersion),
			),
		surface: () => ({ capabilities: [], watches: [watch], checks: [] }),
		...(phase === "design" && { prepareDesign: designs.prepareDesign }),
		verify: (_db, row) => async (signal, pending) => {
			const port = llm(row.progressVersion, pending);
			const answer = await port.complete(
				{
					purpose: "think",
					system: "検査",
					prompt: "入力",
					input: { sources: [source.id], complete: true },
					schema: z.object({ passed: z.boolean() }),
					maxOutputTokens: 80,
				} as unknown as LlmRequest<{ passed: boolean }>,
				signal,
			);
			verified++;
			return [
				{
					criterionId: "root",
					checkRef: "test",
					passed: answer.value.passed,
					evidence: {
						ref: "test-result",
						version: "1",
						digest: "verified",
						summary: "試験成功",
						sources: [source.id],
					},
				},
			];
		},
		verificationCurrent: () => true,
		queue: {
			...queue,
			registerHandler<P, I, O>(handler: HandlerDefinition<P, I, O>) {
				queue.registerHandler<P, I, O>({
					...handler,
					async execute(input, context) {
						const result = await handler.execute(input, context);
						before = accepted();
						if (fault === "speech") speak();
						if (fault === "source") sourceVersion++;
						if (fault === "changed_quote") words = "訂正後の依頼";
						if (fault === "missing_quote") words = null;
						if (fault === "expired") await Bun.sleep(520);
						if (fault === "settings") {
							const s = settings.get();
							s.agency.goalWorkMode = "confirm";
							await settings.apply({
								requestId: crypto.randomUUID(),
								expectedRevision: s.revision,
								settings: s,
								keys: [],
							});
						}
						if (
							fault === "revision" ||
							fault === "withdrawal" ||
							fault === "revocation" ||
							fault === "stop"
						) {
							const row = read();
							await store.write((db) => {
								const target = {
									slot: 1,
									goalId: row.goalId,
									revision: row.goalRevision,
								};
								if (fault === "revision")
									goals.reviseInTransaction(db, access, target, {
										desiredState: "新条件",
										source,
									});
								if (fault === "withdrawal")
									goals.withdrawInTransaction(db, access, target, { source });
								if (fault === "stop")
									goals.setGoalScopeControlInTransaction(db, access, "work", {
										allUntilMs: 50_000,
										speechUntilMs: null,
									});
								if (fault === "revocation") {
									const permit = goals.goalPermitInTransaction(
										db,
										access,
										row,
									)!;
									goals.revokeWorkInTransaction(
										db,
										access,
										row,
										permit.id,
										permit.revision,
									);
								}
							});
						}
						return result;
					},
					settleInTransaction(db, claim, input, outcome) {
						settlements++;
						const apply = () =>
							handler.settleInTransaction(db, claim, input, outcome);
						if (fault === "savepoint" && settlements === 1) {
							db.exec("SAVEPOINT goal_test");
							apply();
							db.exec("ROLLBACK TO goal_test");
							db.exec("RELEASE goal_test");
							const row = goals.progressRowsInTransaction(db)[0]!;
							if (
								row.jobId === claim.jobId &&
								!("adoptions" in row.state) &&
								!accepted()
							)
								rolledBack++;
						}
						if (fault === "outer" && settlements === 1) rollback = true;
						if (
							fault === "outer" &&
							settlements === 2 &&
							!proof() &&
							read().jobId === claim.jobId &&
							!accepted()
						)
							rolledBack++;
						return apply();
					},
				});
			},
		},
	});
	await store.write((db) => {
		const goal = goals.registerInTransaction(
			db,
			access,
			1,
			{
				scopeKey: "work",
				desiredState: original,
				priority: 50,
				source,
				operationKey: "input",
			},
			{
				mode: "goal",
				sourceRef: source.id,
				startedAt: 20,
				deliveryConversationId: "main",
			},
		);
		const key = {
			goalId: goal.id,
			goalRevision: goal.revision,
			principal: access.principal,
		};
		let row = goals.progressInTransaction(db, access, key)!;
		if (phase === "design" || fault === "revocation") {
			row = goals.authorizeWorkInTransaction(db, access, key, {
				operationKey: "edit",
				toolchainRevisionId: "tools",
				workspace: "files",
				impact: "edit",
				scope: {
					version: 1,
					basis: { kind: "message", sourceRefs: [source.id] },
					workspaceRef: "files",
					baselineCommit: "ref",
					readablePaths: ["a"],
					writablePaths: ["a"],
					checks: [],
					expiresAtMs: null,
				},
			}).progress;
		}
		if (phase === "verify") {
			const step = goals.applyDecisionInTransaction(
				db,
				access,
				key,
				{
					kind: "verify",
					criterionIds: ["root"],
					checks: [{ criterionId: "root", checkRef: "test", evidenceRefs: [] }],
					contextId: "test",
					progressVersion: row.progressVersion,
					review: null,
					reason: "検査する",
				},
				{ nowMs: 20, contextId: "test", current: () => true },
			);
			if (step.status !== "applied") throw new Error("fixture_check");
			row = step.progress;
		}
		progress.submitInTransaction(db, row);
	});
	const jobId = read().jobId!;
	return {
		read,
		proof,
		accepted,
		jobId,
		dbPath,
		async run() {
			await store.maintenance!((db) => {
				db.exec("PRAGMA wal_autocheckpoint = 0");
				db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
			});
			submissions = 0;
			commits = 0;
			await queue.tick();
			await waitFor(
				() => !["running", "queued"].includes(queue.get(jobId)!.state),
			);
			return {
				calls,
				submissions,
				commits,
				wal: statSync(dbPath + "-wal").size,
				before,
				accepted: accepted(),
				settlements,
				rolledBack,
				verified,
				status: queue.get(jobId)!.state,
			};
		},
		reports: () =>
			store.read((db) => goals.pendingGoalReportsInTransaction(db)),
		async close(keep = false) {
			progress.close();
			await queue.close(1000);
			await inference.close();
			await store.close();
			if (!keep) rmSync(dir, { force: true, recursive: true });
		},
	};
}

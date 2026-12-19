import type { Database } from "bun:sqlite";
import { getLogger } from "../../infrastructure/logger";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { Capabilities } from "../capabilities";
import type { DecisionInference } from "../inference";
import type { QueueService } from "../queue";
import {
	isStandardExecutionSource,
	isGoalExecutionSource,
	isSupervisedExecutionSource,
	type OwnedSupervisedExecutionSource,
} from "../tool-runtime";
import {
	type Host,
	type Observation,
	type Runner,
	type Work,
} from "./contracts";
import { DECISION_JOB, registerDecisionJobs } from "./jobs";
import { drive, recover, recoverStopped, tryRecovery } from "./driver";
import { createTaskPort } from "./task";
import { goalTaskView } from "./goal-task";
import {
	authorityCurrent,
	closeQuestion,
	escalatePendingQuestion,
	finish,
	newId,
	releaseGoalQuestionSlot,
	requestStop,
	view,
	supervisedView,
	workWorkspace,
} from "./lifecycle";
import { createProgressCache, type ProgressCache } from "./progress";
import { pending, read, save, terminal } from "./repository";
import { createWatch } from "./watch";
import {
	enqueueWorksDependency,
	registerWorksDependencyJobs,
} from "./works-dependency";

export { migrations } from "./repository";
export type { GoalTaskView } from "./goal-task";
export {
	adapterRef,
	codexAdapterRef,
	worksCodexAdapterRef,
	imageAdapterRef,
	worksAdapterRef,
	WorksSelectionRequired,
	type WorksTarget,
	type WorksDependencyApproval,
	type WorksDependencyRequest,
	type Runner,
	type Host,
	type ClaudeRunAuthorization,
	type SupervisedAuthority,
	type SupervisedView,
} from "./contracts";
const log = getLogger("claude-code");

type Deps = {
	store: SqliteStore;
	queue: QueueService;
	capabilities: Capabilities;
	inference: DecisionInference;
	runner?: Runner;
	codex?: { runner: Runner; workspaceRef: string };
	goalRunners?: ReadonlyMap<string, Runner>;
	/** The working folder: the watch pane shows paths inside it relative to it. */
	root?: string;
	protectedPaths?: readonly string[];
	now?: () => number;
};

const capableRunner = (client: Runner | undefined) =>
	!!client?.ready() &&
	!!client.supportsSupervised?.() &&
	!!client.present &&
	!!client.recover &&
	!!client.approveTool;

function supervisedAvailability(
	runner: Runner | undefined,
	goalRunners: Deps["goalRunners"],
	codex: Deps["codex"],
) {
	return (
		forGoal = false,
		workspaceRef?: string,
		assignee: "claude" | "codex" = "claude",
	): boolean => {
		if (assignee === "codex")
			return !!(
				!forGoal &&
				workspaceRef &&
				codex?.workspaceRef === workspaceRef &&
				capableRunner(codex.runner)
			);
		if (forGoal && workspaceRef === undefined)
			return [...(goalRunners?.values() ?? [])].some(capableRunner);
		const registered =
			forGoal || (codex && codex.workspaceRef === workspaceRef);
		return capableRunner(
			registered && workspaceRef ? goalRunners?.get(workspaceRef) : runner,
		);
	};
}

function uniqueRunners(
	runner: Runner | undefined,
	codex: Deps["codex"],
	goals: Deps["goalRunners"],
) {
	return [
		...new Set(
			[runner, codex?.runner, ...(goals?.values() ?? [])].filter(
				(client): client is Runner => !!client,
			),
		),
	];
}

function runnerForWork(
	{
		source,
		supervision,
		works,
		engine,
		codexWorkspaceRef,
	}: Pick<
		Work,
		"source" | "supervision" | "works" | "engine" | "codexWorkspaceRef"
	>,
	runner: Runner | undefined,
	goals: ReadonlyMap<string, Runner> | undefined,
	host: Host | undefined,
	codex: Deps["codex"],
) {
	if (works) return host?.works?.runner(works, engine);
	if (engine === "codex")
		return codex?.workspaceRef === codexWorkspaceRef
			? codex?.runner
			: undefined;
	if (isSupervisedExecutionSource(source)) {
		const workspaceRef = supervision?.authorization.workspaceRef ?? "";
		if (source.goal || (codex && workspaceRef === codex.workspaceRef))
			return goals?.get(workspaceRef);
	}
	return runner;
}

const canSchedule = (work: Work) =>
	!terminal(work) &&
	!work.decisionId &&
	!work.dependency?.jobId &&
	!work.effect &&
	!work.question &&
	work.supervision?.blocked !== "verification_isolation_unavailable" &&
	work.supervision?.blocked !== "workspace_inputs_changed";
const isNewProgress = (
	work: Work,
	observation: Observation | null,
	at: number,
): observation is Observation =>
	work.status === "waiting_child" &&
	!!observation?.evidence?.length &&
	observation.seq > work.progressSeq &&
	at - work.progressAt >= 60_000 &&
	work.progressCalls < 6 &&
	work.maxCalls - work.calls > 4;

function queueDecision(
	db: Database,
	queue: QueueService,
	work: Work,
	mode: Work["decisionMode"],
) {
	work.decisionMode = mode;
	work.decisionId = queue.enqueueInTransaction(db, {
		scope: "claude-code",
		kind: DECISION_JOB,
		dedupeKey: newId(),
		subjectRef: work.id,
		concurrencyKey: `claude-code:${work.id}`,
		lane:
			work.supervision ||
			isGoalExecutionSource(work.source) ||
			mode === "progress"
				? "background"
				: "interactive",
		deadlineAtMs: work.deadline,
		payload: { id: work.id },
		maxAttempts: 1,
	}).job.id;
}

function schedule(
	db: Database,
	host: Host,
	work: Work,
	now: () => number,
	progress: ProgressCache,
	queue: QueueService,
) {
	if (!canSchedule(work)) return;
	if (work.pendingRunnerQuestion) {
		if (work.calls >= work.maxCalls) {
			escalatePendingQuestion(work);
			releaseGoalQuestionSlot(db, host, work);
		} else {
			work.status = "deciding";
			queueDecision(db, queue, work, "question");
		}
		save(db, work, now());
		return;
	}
	if (work.executionId) {
		const at = now();
		const effective = progress.effective(work, at);
		if (!isNewProgress(work, effective.observation, at)) return;
		Object.assign(work, effective);
		work.progressSeq = effective.observation.seq;
		work.progressAt = at;
		queueDecision(db, queue, work, "progress");
	} else {
		if (!work.holdsWorkspace) {
			const workspace = workWorkspace(host, work);
			const reservation = workspace.hold(
				db,
				work.id,
				work.supervision?.authorization,
			);
			if (
				!reservation ||
				(work.supervision && typeof reservation !== "object")
			) {
				if (reservation) workspace.release(db, work.id, true);
				if (work.supervision || isGoalExecutionSource(work.source)) {
					const blocker = workspace.blocker?.(db, work.id);
					const summary =
						blocker?.state === "unknown"
							? "他タスクの停止未確認のため起動を保留しています。"
							: work.supervision?.authorization.mode === "read" ||
								  work.mode === "analysis"
								? "読取り枠が空くまで待機しています。"
								: "編集枠が空くまで待機しています。";
					if (work.summary !== summary) {
						work.summary = summary;
						work.observedAt = now();
						work.notice = newId();
						save(db, work, now());
					}
				}
				return;
			}
			if (work.supervision && typeof reservation === "object")
				work.supervision.lease = reservation;
			work.holdsWorkspace = true;
		}
		if (work.calls >= work.maxCalls)
			finish(db, host, work, "partial", "判断回数の上限に達しました。");
		else {
			work.status = "deciding";
			queueDecision(db, queue, work, "work");
		}
	}
	save(db, work, now());
}
export function createClaudeCode({
	store,
	queue,
	capabilities,
	inference,
	runner,
	codex,
	goalRunners,
	root,
	protectedPaths,
	now = Date.now,
}: Deps) {
	let host: Host | undefined;
	let goalHost: Host["goal"];
	let timer: ReturnType<typeof setInterval> | undefined;
	let maintenance: Promise<void> | undefined;
	let closed = false;
	let nextProbe = 0;
	let nextRecoveryCheck = 0;
	const abortJobs = new Set<string>();
	const progress = createProgressCache();
	const configured = () =>
		!closed &&
		!!host &&
		!!inference.captureUserControlInTransaction &&
		!!inference.executeControl &&
		!!inference.acceptInTransaction;
	const available = () => configured() && !!runner?.ready();
	const codexAvailable = () => configured() && !!codex?.runner.ready();
	const imageAvailable = () =>
		available() &&
		!!host?.imageInTransaction &&
		!!runner?.supportsImageRead?.();
	const runnerFor = (work: Work) =>
		runnerForWork(work, runner, goalRunners, host, codex);
	const runners = uniqueRunners(runner, codex, goalRunners);
	const availabilityListeners = new Set<() => void>();
	const readiness = () =>
		[
			runner?.ready() ?? false,
			codexAvailable(),
			imageAvailable(),
			...runners.map(capableRunner),
		].join(",");
	const managedAvailability = supervisedAvailability(
		runner,
		goalRunners,
		codex,
	);
	const supervisedAvailable: ReturnType<typeof supervisedAvailability> = (
		...args
	) => configured() && !!host?.supervised && managedAvailability(...args);
	function cancel(
		db: Database,
		work: Work,
		reason: "cancel" | "amend" | "expired" | "forgotten",
		operationId?: string,
	) {
		if (!host) return;
		if (work.decisionId) {
			queue.cancelInTransaction(db, work.decisionId, "cancel_requested");
			abortJobs.add(work.decisionId);
		}
		if (work.dependency?.jobId) {
			queue.cancelInTransaction(db, work.dependency.jobId, "cancel_requested");
			abortJobs.add(work.dependency.jobId);
		}
		requestStop(db, host, work, reason, now(), operationId);
		save(db, work, now());
	}

	registerDecisionJobs(queue, inference, () => host, now, kick);
	registerWorksDependencyJobs(queue, store, () => host, now, kick);
	const tasks = createTaskPort({
		capabilities,
		progress,
		getHost: () => host,
		available,
		codexWorkspaceRef: () =>
			codexAvailable() ? codex?.workspaceRef : undefined,
		supervisedAvailable,
		now,
		cancel,
		queueDependency: (db, work) => enqueueWorksDependency(queue, db, work),
	});

	async function maintain() {
		const currentHost = host;
		if (!currentHost || closed) return;
		if (runners.length && now() >= nextProbe) {
			nextProbe = now() + 5_000;
			const previous = readiness();
			await Promise.all(runners.map((client) => client.probe?.()));
			if (readiness() !== previous)
				for (const listener of availabilityListeners) listener();
		}
		if (abortJobs.size) {
			queue.flushCancellations([...abortJobs]);
			abortJobs.clear();
		}
		const checkRecovery = now() >= nextRecoveryCheck;
		if (checkRecovery) nextRecoveryCheck = now() + 5_000;
		const scan = store.readSnapshot((db) => {
			const list = pending(db);
			const at = now();
			progress.prune(list, at);
			if (!list.length) return null;
			return {
				needsWrite: list.some((w) =>
					needsMaintainWrite(db, currentHost, w, progress, at),
				),
				collected: collectPendingWork(list, checkRecovery),
			};
		});
		if (!scan) return;
		const rows = scan.needsWrite
			? await store.write((db) => {
					const list = pending(db);
					for (const work of list) {
						enforceDeadlines(db, currentHost, work, now(), cancel);
						deliverNotice(db, currentHost, work, now());
						schedule(db, currentHost, work, now, progress, queue);
					}
					return collectPendingWork(list, checkRecovery);
				})
			: scan.collected;
		if (scan.needsWrite) queue.wake();
		if (abortJobs.size) {
			queue.flushCancellations([...abortJobs]);
			abortJobs.clear();
		}
		await Promise.allSettled(
			rows.external.map(async (work) => {
				const client = runnerFor(work);
				if (!client) return;
				return drive(
					{
						store,
						progress,
						now,
						cancel,
						cancelDecision(db, jobId) {
							queue.cancelInTransaction(db, jobId, "cancel_requested");
							abortJobs.add(jobId);
						},
					},
					currentHost,
					client,
					work,
				);
			}),
		);
		await Promise.all(
			rows.unconfirmed.map(({ id, source, works }) =>
				tryRecovery((proof) =>
					works
						? recoverAuthorized(id, proof, (db) => {
								const target = read(db, id)?.works;
								return (
									target?.id === works.id &&
									target.generation === works.generation
								);
							})
						: isSupervisedExecutionSource(source)
							? recoverSupervised(source, id, proof)
							: recoverOrdinary(id),
				),
			),
		);
		await retireWorksRunners(rows.idle, runnerFor, store, now);
	}

	function kick() {
		if (closed || maintenance) return maintenance;
		maintenance = maintain()
			.catch(() => {
				log.warn("claude_code.maintenance_failed", {
					reason: "maintenance_failed",
				});
			})
			.finally(() => {
				maintenance = undefined;
			});
		return maintenance;
	}
	async function recoverOrdinary(id: string) {
		const currentHost = host;
		const client = store.read((db) => {
			const work = read(db, id);
			return work ? runnerFor(work) : undefined;
		});
		if (!currentHost || !client) return false;
		const recovered = await recoverStopped(store, currentHost, client, id, now);
		if (recovered) {
			nextProbe = 0;
			void kick();
		}
		return recovered;
	}
	function recoverSupervised(
		source: OwnedSupervisedExecutionSource,
		id: string,
		proof: "process_exit" | "host_reboot",
	) {
		return recoverAuthorized(
			id,
			proof,
			(db) => !!tasks.supervised.viewInTransaction(db, source, id),
		);
	}

	async function recoverAuthorized(
		id: string,
		proof: "process_exit" | "host_reboot",
		current: (db: Database) => boolean,
	) {
		const currentHost = host;
		const owner = store.read((db) => {
			if (!current(db)) return undefined;
			const work = read(db, id);
			return work
				? { client: runnerFor(work), works: !!work.works }
				: undefined;
		});
		const client = owner?.client;
		if (
			!currentHost ||
			!client?.recover ||
			(!owner?.works && !client.supportsSupervised?.())
		)
			return false;
		const recovered = await recover(
			store,
			currentHost,
			client,
			id,
			proof,
			current,
			now,
		);
		if (recovered) {
			nextProbe = 0;
			void kick();
		}
		return recovered;
	}
	return {
		...tasks,
		worksAvailableInTransaction: () =>
			configured() && !!host?.works && host.works.claudeAvailable !== false,
		worksCodexAvailableInTransaction: () =>
			configured() && !!host?.works?.codexAvailable,
		codexAvailableInTransaction: codexAvailable,
		codexWorkspaceRef: codex?.workspaceRef,
		imageAvailableInTransaction: imageAvailable,
		workingDirectory: root,
		protectedPaths,
		watch: createWatch({ store, runnerFor, root, now }),
		onAvailabilityChange(listener: () => void) {
			availabilityListeners.add(listener);
			return () => {
				availabilityListeners.delete(listener);
			};
		},
		availableInTransaction: available,
		supervisedAvailableInTransaction: supervisedAvailable,
		configure(value: Host) {
			host = goalHost ? { ...value, goal: goalHost } : value;
		},
		configureGoal(value: NonNullable<Host["goal"]>) {
			goalHost = value;
			if (host) host = { ...host, goal: value };
		},
		sourceRunInTransaction(db: Database, id: string) {
			const work = read(db, id);
			return work && isStandardExecutionSource(work.source)
				? work.source.runId
				: null;
		},
		recoverSupervised,
		recover: kick,
		start() {
			timer ??= setInterval(kick, 500);
			timer.unref?.();
			void kick();
		},
		flush() {
			void kick();
		},
		async close() {
			closed = true;
			clearInterval(timer);
			await maintenance;
			progress.clear();
		},
	};
}

export type ClaudeCodeService = ReturnType<typeof createClaudeCode>;

async function retireWorksRunners(
	idle: readonly Work[],
	runnerFor: (work: Work) => Runner | undefined,
	store: SqliteStore,
	now: () => number,
) {
	await Promise.allSettled(
		idle.map(async (work) => {
			const client = runnerFor(work);
			if (client?.retireIdle && !(await client.retireIdle())) return;
			if (!client && work.works) return;
			await store.write((db) => {
				const saved = read(db, work.id);
				if (!saved?.idlePending || saved.generation !== work.generation) return;
				saved.idlePending = false;
				save(db, saved, now());
			});
		}),
	);
}

function collectPendingWork(rows: Work[], checkRecovery: boolean) {
	const external: Work[] = [];
	const unconfirmed: Work[] = [];
	const idle: Work[] = [];
	for (const work of rows) {
		if (work.idlePending) idle.push(work);
		if (
			(work.executionId || work.effect?.kind === "read_events") &&
			!terminal(work)
		)
			external.push(work);
		if (
			checkRecovery &&
			work.stop === "unconfirmed" &&
			(work.works ||
				isSupervisedExecutionSource(work.source) ||
				work.executionId)
		)
			unconfirmed.push(work);
	}
	return { external, unconfirmed, idle };
}

function needsMaintainWrite(
	db: Database,
	currentHost: Host,
	work: Work,
	progress: ProgressCache,
	at: number,
): boolean {
	if (!terminal(work) && work.effect?.kind !== "stop") {
		const authorityRevoked = work.dependency?.jobId
			? !currentHost.works?.dependencies ||
				!isStandardExecutionSource(work.source) ||
				!currentHost.validSourceInTransaction(db, work.source)
			: !authorityCurrent(currentHost, db, work);
		if (
			work.deadline <= at ||
			authorityRevoked ||
			(work.question && work.question.expiresAt <= at)
		)
			return true;
	}
	if (work.notice) return true;
	if (canSchedule(work)) {
		if (work.pendingRunnerQuestion) return true;
		if (work.executionId) {
			if (isNewProgress(work, progress.effective(work, at).observation, at))
				return true;
		} else {
			return true;
		}
	}
	return false;
}

function enforceDeadlines(
	db: Database,
	currentHost: Host,
	work: Work,
	at: number,
	cancel: (db: Database, work: Work, reason: "expired" | "forgotten") => void,
) {
	if (terminal(work) || work.effect?.kind === "stop") return;
	const authorityRevoked = work.dependency?.jobId
		? !currentHost.works?.dependencies ||
			!isStandardExecutionSource(work.source) ||
			!currentHost.validSourceInTransaction(db, work.source)
		: !authorityCurrent(currentHost, db, work);
	if (
		work.deadline <= at ||
		authorityRevoked ||
		((!!work.supervision || isGoalExecutionSource(work.source)) &&
			(work.question?.expiresAt ?? Infinity) <= at)
	) {
		cancel(
			db,
			work,
			work.deadline <= at || (work.question?.expiresAt ?? Infinity) <= at
				? "expired"
				: "forgotten",
		);
		return;
	}
	if (!work.supervision && work.question && work.question.expiresAt <= at) {
		const fromRunner = work.questionFromRunner;
		closeQuestion(db, currentHost, work);
		work.status = fromRunner && work.executionId ? "waiting_child" : "deciding";
		work.summary = "質問の回答期限が過ぎたため、状況を再確認しています。";
		work.observedAt = at;
		save(db, work, at);
	}
}

function deliverNotice(
	db: Database,
	currentHost: Host,
	work: Work,
	at: number,
) {
	if (!work.notice) return;
	if (isGoalExecutionSource(work.source)) {
		if (!work.forgotten)
			currentHost.goal?.observeInTransaction?.(
				db,
				work.source,
				goalTaskView(work),
			);
		work.notice = null;
		save(db, work, at);
		return;
	}
	const notice =
		work.supervision && isSupervisedExecutionSource(work.source)
			? currentHost.supervised?.observeInTransaction(
					db,
					work.source,
					supervisedView(work),
					work.notice,
				)
			: isStandardExecutionSource(work.source) &&
				currentHost.deliverInTransaction(db, view(work), work.notice);
	if (notice) {
		work.deliveredNotice = work.notice;
		work.notice = null;
		save(db, work, at);
	}
}

import { factReply } from "./consultation-output";
import {
	rejectionReason,
	routeShape,
	rejectConsultation,
} from "../../domains/projects";
import type { Database } from "bun:sqlite";
import {
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
	type Conversation,
} from "../../domains/conversation/contracts";
import type { DialogueService } from "../../domains/dialogue";
import type {
	Run,
	PublicSubmit,
	AttachmentPreflight,
	RunProgress,
	ScreenObservation,
} from "../../domains/dialogue/contracts";
import {
	describePreparation,
	type Projects,
	type ConsultationOrigin,
} from "../../domains/projects";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { waitForShared } from "../../infrastructure/wait-for-shared";
import { canonicalJson, sha256Hex } from "../../infrastructure/digest";
import type { projectDialogue } from "./dialogue";
import type { consultationGate } from "./consultation-gate";
import type { Read, WithRead } from "./consultation-reader";
import { classifyConsultation, answerConsultation } from "./consultation-agent";
import { PROJECTS_TOOLCHAIN_ID } from "./adapter";
import { getLogger } from "../../infrastructure/logger";

type Trace = {
	phase:
		"screen" | "stage" | "route" | "inspect" | "answer" | "commit" | "delivery";
	started: number;
	inferenceFailed?: boolean;
	runId?: string;
	route?: ReturnType<typeof routeShape>;
};
function reportFailure(id: string, error: unknown, trace: Trace) {
	const fields = {
		requestId: id,
		runId: trace.runId,
		phase: trace.phase,
		reason:
			trace.inferenceFailed && rejectionReason(error) === "unexpected"
				? ("inference_unavailable" as const)
				: rejectionReason(error),
		durationMs: Math.round(performance.now() - trace.started),
		...trace.route,
	};
	try {
		getLogger("projects").warn("projects.consultation_failed", fields);
	} catch {
		/* Diagnostic output must not change a receipt. */
	}
	return fields;
}
export type ConsultationFailure = ReturnType<typeof reportFailure>;
type State = NonNullable<ReturnType<Projects["consultations"]["state"]>>;
type Origin = ConsultationOrigin & { screen?: ScreenObservation };
function outcome(s: State) {
	return {
		projectEffect: s.projectEffect,
		...(s.projectFailure && s.projectEffect === "none"
			? { projectFailure: s.projectFailure }
			: s.status === "failed" && s.projectEffect === "unknown"
				? { projectFailure: "outcome_unknown" as const }
				: {}),
	};
}
function publicFailure(error: unknown) {
	switch (rejectionReason(error)) {
		case "thread_missing":
		case "thread_mismatch":
		case "target_ambiguous":
		case "multiple_threads":
		case "duplicate_target":
			return "target_required";
		case "confirmation_changed":
		case "screen_expired":
		case "order_changed":
		case "presentation_changed":
		case "version_changed":
		case "publication_changed":
			return "view_changed";
		default:
			return "not_applied";
	}
}
function projectRun(s: State): Run {
	const display = s.presentation ? JSON.parse(s.presentation) : null;
	const acknowledged = s.background && !!s.answerId;
	return {
		projectIntake: true,
		...outcome(s),
		id: s.id,
		requestId: s.id,
		conversationId: s.conversationId,
		sourceKind: s.voice ? "voice" : "manual",
		utteranceId: s.voice,
		scheduleId: null,
		occurrenceId: null,
		jobId: null,
		specialistSessionId: null,
		status: acknowledged ? "completed" : s.status,
		revision: s.generation + (s.answerId ? 3 : s.planId ? 2 : 1),
		inputMessageId: s.inputId ?? s.id,
		answerMessageId: s.answerId,
		createdAt: s.createdAt,
		updatedAt: s.updatedAt,
		deadlineAt: null,
		error:
			!acknowledged && s.status === "failed"
				? "project_intent_unavailable"
				: null,
		...(s.planId ? { projectPlanId: s.planId } : {}),
		...(s.background ? { projectPreparation: true as const } : {}),
		...(display ? { projectOpen: { id: s.id, ...display } } : {}),
	};
}
function fingerprint(input: PublicSubmit) {
	const screen = input.viewing?.screen;
	return sha256Hex(
		canonicalJson(
			{
				...input,
				...(screen
					? {
							viewing: {
								...input.viewing,
								screen: {
									...screen,
									sequence: undefined,
									observedAt: undefined,
								},
							},
						}
					: {}),
			},
			{ keyOrder: "codeUnit", omitUndefined: true },
		),
	);
}
function attachmentDigest(input: PublicSubmit) {
	const { text, requestId, conversationId, viewing, addressee } = input;
	return fingerprint({ text, requestId, conversationId, viewing, addressee });
}
// Stay inside the HTTP idle timeout, leaving room for the receipt transaction.
const routingMs = 55_000;
const unavailable = () => new Error("project_intent_unavailable");
type Voice = {
	signal?: AbortSignal;
	utteranceId: string;
	link(db: Database, run: Run): void;
	acceptAnswer(db: Database, run: Run): void;
	valid(db: Database): void;
};
function projectDisplay(
	legacy: ReturnType<typeof projectDialogue>,
	c: Projects["consultations"],
	value: Conversation,
) {
	const view = legacy.display(value);
	const ids = new Set(view.messages.map((m) => m.id));
	for (const s of c.list(owner, value.id)) {
		const add = (
			role: "user" | "assistant",
			id: string | null,
			text: string | null,
			createdAt: string,
		) => {
			if (!id || !text || ids.has(id)) return;
			ids.add(id);
			view.messages.push({
				id,
				text,
				role,
				createdAt,
				runId: s.id,
				conversationId: value.id,
			});
			view.revision++;
		};
		add("user", s.inputId, s.input, s.createdAt);
		add("assistant", s.answerId, s.answer, s.updatedAt);
	}
	view.messages.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
	return view;
}

function consultationAttachments(
	store: SqliteStore,
	c: Projects["consultations"],
	gate: ReturnType<typeof consultationGate>,
	withRead: WithRead,
	privateRead: WithRead,
) {
	const preflighted = new Map<
		string,
		{ fingerprint: string; publication: string; expires?: number }
	>();
	return {
		async preflight(input: AttachmentPreflight) {
			const id = input.requestId;
			// A new attempt invalidates both a previous grant and an unfinished check.
			preflighted.delete(id);
			const shown = gate.forInput(input);
			if (!shown?.publication) return true;
			const { publication, screen } = shown;
			// A normal picture is shown to the conversation agent. No private
			// classifier sees its caption. Submission checks the real attachments.
			if (
				!screen &&
				!input.toolchainId &&
				input.imagesOnly &&
				!input.fileIds?.length
			)
				return true;
			const o = {
				owner,
				publication,
				conversationId: input.conversationId,
				intakeId: input.requestId,
				screen,
				...(!screen && { conversationEntry: true as const }),
			};
			for (const [key, entry] of preflighted)
				if (entry.expires && Date.now() >= entry.expires)
					preflighted.delete(key);
			const check = { fingerprint: attachmentDigest(input), publication };
			preflighted.set(id, check);
			try {
				const route = await (screen ? withRead : privateRead)((read) =>
					classifyConsultation(
						read,
						input.text,
						input.toolchainId === PROJECTS_TOOLCHAIN_ID,
						store.read((db) => c.candidates(db, o, gate)),
						AbortSignal.timeout(routingMs),
						undefined,
						!screen,
					),
				);
				gate.requireOrigin(input.conversationId, shown);
				if (preflighted.get(id) !== check || route.route !== "ordinary")
					return false;
				preflighted.set(id, { ...check, expires: Date.now() + 90000 });
				return true;
			} finally {
				if (preflighted.get(id) === check) preflighted.delete(id);
			}
		},
		takePreflight(input: PublicSubmit, publication: string) {
			const allowed = preflighted.get(input.requestId);
			preflighted.delete(input.requestId);
			return !!(
				allowed?.expires &&
				allowed.expires > Date.now() &&
				allowed.publication === publication &&
				allowed.fingerprint === attachmentDigest(input) &&
				(input.attachmentIds?.length || input.fileIds?.length)
			);
		},
	};
}

type ActivePlans = Map<
	string,
	{ controller: AbortController; finished: Promise<void> }
>;
function consultationProcessor(
	store: SqliteStore,
	projects: Projects,
	gate: ReturnType<typeof consultationGate>,
	main: SqliteStore,
	wake: () => void,
	takePreflight: ReturnType<typeof consultationAttachments>["takePreflight"],
	plans: ActivePlans,
	openingIntent?: DialogueService["openingIntent"],
) {
	const c = projects.consultations;
	function write<T>(
		joinsConversation: boolean,
		action: (project: Database, core: Database) => T,
	) {
		return joinsConversation
			? main.write((db) => action(projects.transactions.writer(db), db))
			: store.write((db) => action(db, db));
	}
	return async function process(
		input: PublicSubmit,
		o: Origin,
		ordinary: DialogueService["submit"],
		voice: Voice | undefined,
		controller: AbortController,
		accept: (run: Run) => void,
		read: Read,
		trace: Trace,
		releaseIntake: () => void,
		previous?: Promise<void>,
	) {
		const requireOpen = () => {
			controller.signal.throwIfAborted();
			gate.requireOrigin(o.conversationId, o);
		};
		const readOnScreen: Read = async (...args) => {
			requireOpen();
			try {
				return await read(...args);
			} catch (error) {
				trace.inferenceFailed = true;
				throw error;
			}
		};
		requireOpen();
		const id = input.requestId;
		trace.phase = "route";
		const preflight = takePreflight(input, o.publication);
		// The normal work intake needs the actual picture references. It runs
		// once after attachment binding, with pixels reserved for the reply.
		const conversationImages =
			o.conversationEntry &&
			!input.toolchainId &&
			!!input.attachmentIds?.length &&
			!input.fileIds?.length;
		const combined =
			openingIntent &&
			o.conversationEntry &&
			!input.toolchainId &&
			!input.attachmentIds?.length &&
			!input.fileIds?.length;
		const opening = combined
			? await openingIntent!(
					input,
					store.read((db) => c.intakeContext(db, o)),
					AbortSignal.any([controller.signal, AbortSignal.timeout(routingMs)]),
					voice && { utteranceId: voice.utteranceId, valid: voice.valid },
				)
			: undefined;
		const general = async () => {
			try {
				const run = await ordinary(
					input,
					(db) => {
						requireOpen();
						voice?.valid(db);
						c.general(projects.transactions.writer(db), o, gate);
					},
					(db, run) => {
						c.generalRun(projects.transactions.writer(db), o, run.id);
						if (opening && !opening.project) opening.adopt(db, run);
					},
				);
				accept(run);
			} catch (error) {
				if (opening && !opening.project) await opening.discard();
				throw error;
			}
		};
		if (conversationImages || preflight || (opening && !opening.project))
			return general();
		releaseIntake();
		// Serialize access to a project's state only after intake selects it.
		if (previous) await waitForShared(previous, controller.signal);
		requireOpen();
		const candidates = store.read((db) => c.candidates(db, o, gate));
		trace.route = routeShape(candidates);
		const route = await classifyConsultation(
			readOnScreen,
			input.text,
			!!opening?.project || input.toolchainId === PROJECTS_TOOLCHAIN_ID,
			candidates,
			AbortSignal.any([controller.signal, AbortSignal.timeout(routingMs)]),
			(r) => {
				trace.route = routeShape(candidates, r);
			},
			!o.screen,
		);
		if (route.route === "ordinary") return general();
		if (input.attachmentIds?.length || input.fileIds?.length)
			throw new Error("project_attachment_unavailable");
		const joinsConversation = !!(voice || o.conversationEntry);
		trace.phase = "inspect";
		const snapshot = await write(joinsConversation, (db, core) => {
			requireOpen();
			voice?.valid(core);
			c.start(db, o);
			const captured = gate.invoke(db, o, "projects.consult", () =>
				c.inspect(db, o, gate, route),
			);
			if (voice) voice.link(core, projectRun(captured.state));
			return captured;
		});
		trace.runId = id;
		trace.phase = "answer";
		accept(projectRun(snapshot.state));
		const signal = AbortSignal.any([
			controller.signal,
			AbortSignal.timeout(120000),
		]);
		const result = snapshot.control
			? factReply(snapshot.control.text, snapshot.control.kind === "clarify")
			: await answerConsultation(
					readOnScreen,
					snapshot.data,
					(ref) => {
						requireOpen();
						return store.read((db) =>
							gate.invoke(db, o, "projects.consult", () => {
								const latest = c.inspect(db, o, gate, route);
								if (latest.stamp !== snapshot.stamp)
									rejectConsultation(
										"basis_changed",
										"project_intent_unavailable",
									);
								return (
									latest.documents.find((x) => x.ref === ref) ??
									(() => {
										throw unavailable();
									})()
								);
							}),
						);
					},
					signal,
					!!voice,
				);
		trace.phase = "commit";
		const committed = await write(joinsConversation, (db, core) => {
			signal.throwIfAborted();
			requireOpen();
			voice?.acceptAnswer(core, projectRun(snapshot.state));
			if (route.progressOnly) {
				const latest = c.inspect(db, o, gate, route);
				return c.commit(
					db,
					o,
					gate,
					route,
					latest,
					factReply(latest.control!.text),
				);
			}
			return c.commit(
				db,
				o,
				gate,
				route,
				snapshot,
				result,
				o.conversationEntry ? gate.bindGoal?.(core, o) : undefined,
			);
		});
		trace.phase = "delivery";
		if (committed.cancelPlan) c.stopPlan(committed.cancelPlan);
		if (committed.wake) wake();
		if (committed.ticket) {
			const finished = c
				.launch(
					o,
					gate,
					committed.ticket,
					AbortSignal.any([
						controller.signal,
						AbortSignal.timeout(o.screen ? 300000 : 10 * 60_000),
					]),
				)
				.catch((error) => {
					reportFailure(id, error, trace);
				})
				.finally(() => plans.delete(id));
			plans.set(id, { controller, finished });
		}
	};
}
export function createConsultationDialogue(
	store: SqliteStore,
	projects: Projects,
	legacy: ReturnType<typeof projectDialogue>,
	gate: ReturnType<typeof consultationGate>,
	withRead: WithRead,
	wake: () => void,
	main: SqliteStore,
	onFailure?: (failure: ConsultationFailure) => void,
	privateRead: WithRead = withRead,
	openingIntent?: DialogueService["openingIntent"],
) {
	const c = projects.consultations;
	const inflight = new Map<
		string,
		{ digest: string; promise: Promise<Run>; controller: AbortController }
	>();
	const conversations = new Map<string, Promise<void>>();
	const intakes = new Map<string, Promise<void>>();
	function reserveIntake(conversationId: string) {
		// Keep ordinary acceptance in arrival order, even when the middle
		// request is cancelled. A selected project leaves this queue immediately.
		const priorIntake = intakes.get(conversationId);
		const intake = Promise.withResolvers<void>();
		const accepted = Promise.all([priorIntake, intake.promise]).then(() => {
			if (intakes.get(conversationId) === accepted)
				intakes.delete(conversationId);
		});
		intakes.set(conversationId, accepted);
		return { priorIntake, releaseIntake: intake.resolve };
	}
	const { preflight, takePreflight } = consultationAttachments(
		store,
		c,
		gate,
		withRead,
		privateRead,
	);
	const plans = new Map<
		string,
		{ controller: AbortController; finished: Promise<void> }
	>();
	const enabled = gate.publication;
	const get = (id: string) => {
		const s = c.state(owner, id);
		return s ? (s.runId === s.id ? projectRun(s) : null) : legacy.get(id);
	};
	const process = consultationProcessor(
		store,
		projects,
		gate,
		main,
		wake,
		takePreflight,
		plans,
		openingIntent,
	);
	async function submit(
		input: PublicSubmit,
		ordinary: DialogueService["submit"],
		voice?: Voice,
	): Promise<Run> {
		const { requestId: id, conversationId } = input;
		const prior = c.state(owner, id);
		const current = inflight.get(id);
		const recorded = current ?? prior;
		if (recorded && recorded.digest !== fingerprint(input))
			throw new Error("request_conflict");
		if (current) return current.promise;
		if (prior) {
			if (prior.route === "general") return ordinary(input);
			if (prior.runId) {
				if (!c.replayable(owner, prior)) throw unavailable();
				return projectRun(prior);
			}
			if (
				prior.status !== "failed" ||
				voice ||
				prior.voice ||
				prior.consultationId
			)
				throw unavailable();
		}
		const trace: Trace = { phase: "screen", started: performance.now() };
		const report = (error: unknown) => {
			const failure = reportFailure(id, error, trace);
			try {
				onFailure?.(failure);
			} catch {
				/* Best effort only. */
			}
		};
		let shown;
		try {
			shown = gate.forInput(input);
		} catch (e) {
			report(e);
			throw e;
		}
		trace.phase = "stage";
		if (!shown) {
			if (prior) throw unavailable();
			// A captionless image skips classification, but still belongs in the
			// same acceptance order as the surrounding conversation.
			const order =
				!input.text && input.attachmentIds?.length
					? reserveIntake(conversationId)
					: undefined;
			try {
				if (order?.priorIntake) await order.priorIntake;
				// Receipts created before consultations can still reserve this request ID.
				if (c.hasPrivateIntake(owner, id)) throw new Error("request_conflict");
				return await ordinary(input);
			} finally {
				order?.releaseIntake();
			}
		}
		const { publication, screen } = shown;
		if (prior && prior.publication !== publication) throw unavailable();
		if (!publication)
			return voice
				? ordinary(input)
				: legacy.submit(input, ordinary, () =>
						gate.requireOrigin(conversationId, shown),
					);
		const digest = prior?.digest ?? fingerprint(input);
		const o: Origin = {
			owner,
			conversationId,
			intakeId: id,
			generation: prior?.generation,
			publication,
			screen,
			...(!screen && { conversationEntry: true as const }),
			voice: voice?.utteranceId,
		};
		const controller = new AbortController();
		const abortInput = () => controller.abort();
		voice?.signal?.throwIfAborted();
		voice?.signal?.addEventListener("abort", abortInput, { once: true });
		const { promise, resolve, reject } = Promise.withResolvers<Run>();
		inflight.set(id, { digest, promise, controller });
		const previous = conversations.get(conversationId);
		const { priorIntake, releaseIntake } = reserveIntake(conversationId);
		const stage = store.write((db) => {
			controller.signal.throwIfAborted();
			gate.requireOrigin(conversationId, shown);
			if (voice) main.read(voice.valid);
			return c.stage(db, o, input.text, digest);
		});
		const done = stage
			.then(() => priorIntake && waitForShared(priorIntake, controller.signal))
			.then(() =>
				(screen ? withRead : privateRead)((read) =>
					process(
						input,
						o,
						ordinary,
						voice,
						controller,
						resolve,
						read,
						trace,
						releaseIntake,
						previous,
					),
				),
			)
			.catch(async (error) => {
				report(error);
				await c
					.cancel(owner, id, "failed", publicFailure(error), o.generation ?? 0)
					.catch(() => {});
				reject(
					error instanceof Error &&
						[
							"project_attachment_unavailable",
							"project_revision_changed",
							"request_conflict",
							"voice_turn_inactive",
							"permission_revoked",
						].includes(error.message)
						? error
						: unavailable(),
				);
			})
			.finally(() => {
				releaseIntake();
				voice?.signal?.removeEventListener("abort", abortInput);
				inflight.delete(id);
			});
		const drained = Promise.all([previous, done]).then(() => {
			if (conversations.get(conversationId) === drained)
				conversations.delete(conversationId);
		});
		conversations.set(conversationId, drained);
		return promise;
	}
	function subscribe(id: string, listener: (p: RunProgress) => void) {
		let last = "";
		const send = () => {
			const run = get(id);
			const status = run?.status ?? "interrupted";
			const key = status + run?.revision;
			if (last === key) return;
			last = key;
			listener({ runId: id, status, text: "" });
		};
		const stop = c.subscribe(send);
		send();
		return stop;
	}
	async function cancel(id: string, withdrawConversationId?: string) {
		const s = await c.cancel(
			owner,
			id,
			"cancelled",
			undefined,
			undefined,
			withdrawConversationId,
		);
		if (!s) return null;
		inflight.get(id)?.controller.abort();
		plans.get(id)?.controller.abort();
		return projectRun(s);
	}
	const display = (value: Conversation) => projectDisplay(legacy, c, value);
	return {
		...legacy,
		submit,
		get,
		subscribe,
		cancel,
		stopReply(id: string) {
			const s = c.state(owner, id);
			return s?.background && s.answerId
				? Promise.resolve(projectRun(s))
				: cancel(id);
		},
		enabled,
		conversationEnabled: gate.conversationEnabled,
		recover: c.recover,
		answer: (id: string) => c.state(owner, id)?.answer ?? null,
		heard: (db: Database, id: string, full: boolean) =>
			c.state(owner, id)?.voice
				? c.heard(projects.transactions.writer(db), owner, id, full)
				: false,
		intake(id: string) {
			const s = c.state(owner, id);
			const progress =
				s?.planId && c.progress(owner, s.conversationId, s.planId);
			return s
				? {
						status: s.status,
						runId: s.runId,
						conversationId: s.conversationId,
						planId: s.planId,
						...(progress && {
							progress,
							progressText: describePreparation(progress, null),
						}),
						...outcome(s),
					}
				: null;
		},
		preflight,
		list(id: string) {
			const saved = c.list(owner, id);
			const ids = new Set(saved.map((s) => s.id));
			return [
				...legacy.list(id).filter((r) => !ids.has(r.id)),
				...saved.map(projectRun),
			].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		},
		display,
		async readDisplay(value: Conversation) {
			const shown = display(value);
			await c.displayed(
				owner,
				value.id,
				shown.messages.filter((m) => m.role === "assistant").map((m) => m.id),
			);
			return shown;
		},
		async close() {
			for (const entry of inflight.values()) entry.controller.abort();
			for (const task of plans.values()) task.controller.abort();
			await Promise.allSettled(conversations.values());
			await Promise.allSettled(
				Array.from(plans.values(), (task) => task.finished),
			);
		},
	};
}

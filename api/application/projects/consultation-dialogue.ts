import type { Database } from "bun:sqlite";
import {
	CONVERSATION_DEFAULT_PRINCIPAL as owner,
	type Conversation,
} from "../../domains/conversation/contracts";
import type { DialogueService } from "../../domains/dialogue";
import type {
	Run,
	PublicSubmit,
	RunProgress,
} from "../../domains/dialogue/contracts";
import type {
	Projects,
	ConsultationGate,
	ConsultationOrigin,
} from "../../domains/projects";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { canonicalJson, sha256Hex } from "../../infrastructure/digest";
import type { projectDialogue } from "./dialogue";
import type { Read, WithRead } from "./consultation-reader";
import { classifyConsultation, answerConsultation } from "./consultation-agent";
import { PROJECTS_TOOLCHAIN_ID } from "./adapter";

type State = NonNullable<ReturnType<Projects["consultations"]["state"]>>;
function projectRun(s: State): Run {
	const display = s.presentation ? JSON.parse(s.presentation) : null;
	return {
		projectIntake: true,
		id: s.id,
		requestId: s.id,
		conversationId: s.conversationId,
		sourceKind: s.voice ? "voice" : "manual",
		utteranceId: s.voice,
		scheduleId: null,
		occurrenceId: null,
		jobId: null,
		specialistSessionId: null,
		status: s.status,
		revision: s.generation + (s.answerId ? 3 : s.planId ? 2 : 1),
		inputMessageId: s.inputId ?? s.id,
		answerMessageId: s.answerId,
		createdAt: s.createdAt,
		updatedAt: s.updatedAt,
		deadlineAt: null,
		error: s.status === "failed" ? "project_intent_unavailable" : null,
		...(s.planId ? { projectPlanId: s.planId } : {}),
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
const bypass = (input: PublicSubmit) =>
	!input.text ||
	!!(input.toolchainId && input.toolchainId !== PROJECTS_TOOLCHAIN_ID) ||
	!!(
		input.addressee &&
		("screen" in input.addressee || input.addressee.sessionId)
	);
// Stay inside the HTTP idle timeout, leaving room for the receipt transaction.
const routingMs = 55_000;
const unavailable = () => new Error("project_intent_unavailable");
type Voice = {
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

export function createConsultationDialogue(
	store: SqliteStore,
	projects: Projects,
	legacy: ReturnType<typeof projectDialogue>,
	gate: ConsultationGate,
	withRead: WithRead,
	wake: () => void,
	main: SqliteStore,
) {
	const c = projects.consultations;
	function write<T>(voice:Voice|undefined,action:(project:Database,core:Database)=>T) {
		return voice?main.write(db=>action(projects.transactions.writer(db),db)):store.write(db=>action(db,db));
	}
	const inflight = new Map<
		string,
		{ digest: string; promise: Promise<Run>; controller: AbortController }
	>();
	const conversations = new Map<string, Promise<void>>();
	const preflighted = new Map<
		string,
		{ fingerprint: string; publication: string; expires: number }
	>();
	const plans = new Map<string, AbortController>();
	const enabled = () => store.read((db) => gate.publication(db));
	const get = (id: string) => {
		const s = c.state(owner, id);
		return s ? (s.runId === s.id ? projectRun(s) : null) : legacy.get(id);
	};
	async function process(
		input: PublicSubmit,
		o: ConsultationOrigin,
		ordinary: DialogueService["submit"],
		voice: Voice | undefined,
		controller: AbortController,
		accept: (run: Run) => void,
		read: Read,
	) {
		const id = input.requestId;
		const candidates = store.read((db) => c.candidates(db, o, gate));
		const allowed = preflighted.get(id);
		preflighted.delete(id);
		const route =
			allowed &&
			allowed.expires > Date.now() &&
			allowed.publication === o.publication &&
			allowed.fingerprint === attachmentDigest(input) &&
			(input.attachmentIds?.length || input.fileIds?.length)
				? {
						route: "ordinary" as const,
						consultation: "new" as const,
						targetRefs: [],
					}
				: await classifyConsultation(
						read,
						input.text,
						input.toolchainId === PROJECTS_TOOLCHAIN_ID,
						candidates,
						AbortSignal.any([
							controller.signal,
							AbortSignal.timeout(routingMs),
						]),
					);
		if (route.route === "ordinary") {
			const run = await ordinary(
				input,
				(db) => c.general(projects.transactions.writer(db), o, gate),
				(db, run) => c.generalRun(projects.transactions.writer(db), o, run.id),
			);
			accept(run);
			return;
		}
		if (input.attachmentIds?.length || input.fileIds?.length)
			throw new Error("project_attachment_unavailable");
		const snapshot = await write(voice,(db,core) => {
			voice?.valid(core);
			c.start(db, o);
			const captured = gate.invoke(db, o, "projects.consult", () =>
				c.inspect(db, o, gate, route),
			);
			if (voice) voice.link(core, projectRun(captured.state));
			return captured;
		});
		accept(projectRun(snapshot.state));
		const signal = AbortSignal.any([
			controller.signal,
			AbortSignal.timeout(120000),
		]);
		const result = await answerConsultation(
			read,
			snapshot.data,
			(ref) =>
				store.read((db) =>
					gate.invoke(db, o, "projects.consult", () => {
						const latest = c.inspect(db, o, gate, route);
						if (latest.stamp !== snapshot.stamp) throw unavailable();
						return (
							latest.documents.find((x) => x.ref === ref) ??
							(() => {
								throw unavailable();
							})()
						);
					}),
				),
			signal,
			!!voice,
		);
		const committed = await write(voice,(db,core) => {
			signal.throwIfAborted();
			voice?.acceptAnswer(core, projectRun(snapshot.state));
			return c.commit(db, o, gate, route, snapshot.stamp, result);
		});
		if (committed.wake) wake();
		if (committed.ticket) {
			plans.set(id, controller);
			void c
				.launch(
					o,
					gate,
					committed.ticket,
					AbortSignal.any([controller.signal, AbortSignal.timeout(300000)]),
				)
				.finally(() => plans.delete(id));
		}
	}
	function submit(
		input: PublicSubmit,
		ordinary: DialogueService["submit"],
		voice?: Voice,
	): Promise<Run> {
		const { requestId: id, conversationId } = input;
		const publication = enabled();
		const prior = c.state(owner, id);
		if (!prior && (!publication || bypass(input)))
			return voice || bypass(input)
				? ordinary(input)
				: legacy.submit(input, ordinary);
		const digest = fingerprint(input);
		const current = inflight.get(id);
		if (
			(current && current.digest !== digest) ||
			(prior && prior.digest !== digest)
		)
			return Promise.reject(new Error("request_conflict"));
		if (current) return current.promise;
		if (prior) {
			if (prior.route === "general") return ordinary(input);
			if (prior.runId)
				return c.replayable(owner, prior)
					? Promise.resolve(projectRun(prior))
					: Promise.reject(unavailable());
			if (
				prior.status !== "failed" ||
				prior.publication !== publication ||
				voice ||
				prior.voice ||
				prior.consultationId
			)
				return Promise.reject(unavailable());
		}
		if (!publication) return Promise.reject(unavailable());
		const o: ConsultationOrigin = {
			owner,
			conversationId,
			intakeId: id,
			generation: prior?.generation,
			publication,
			screen: input.viewing?.screen ?? undefined,
			voice: voice?.utteranceId,
		};
		const controller = new AbortController();
		const { promise, resolve, reject } = Promise.withResolvers<Run>();
		inflight.set(id, { digest, promise, controller });
		const previous = conversations.get(conversationId);
		const stage = store.write((db) => {
			if(voice)main.read(voice.valid);
			return c.stage(db, o, input.text, digest);
		});
		const done = Promise.all([stage, previous])
			.then(() =>
				withRead((read) =>
					process(input, o, ordinary, voice, controller, resolve, read),
				),
			)
			.catch(async (error) => {
				await c.cancel(owner, id, "failed").catch(() => {});
				reject(
					error instanceof Error &&
						[
							"project_attachment_unavailable",
							"request_conflict",
							"voice_turn_inactive",
							"permission_revoked",
						].includes(error.message)
						? error
						: unavailable(),
				);
			})
			.finally(() => {
				inflight.delete(id);
				if (conversations.get(conversationId) === done)
					conversations.delete(conversationId);
			});
		conversations.set(conversationId, done);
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
	async function cancel(id: string) {
		const s = await c.cancel(owner, id);
		if (!s) return null;
		inflight.get(id)?.controller.abort();
		plans.get(id)?.abort();
		return projectRun(s);
	}
	const display = (value: Conversation) => projectDisplay(legacy, c, value);
	return {
		...legacy,
		submit,
		get,
		subscribe,
		cancel,
		enabled,
		recover: c.recover,
		answer: (id: string) => c.state(owner, id)?.answer ?? null,
		heard: (db: Database, id: string, full: boolean) =>
			c.state(owner,id)?.voice ? c.heard(projects.transactions.writer(db), owner, id, full) : false,
		intake(id: string) {
			const s = c.state(owner, id);
			return s
				? {
						status: s.status,
						runId: s.runId,
						conversationId: s.conversationId,
						planId: s.planId,
					}
				: null;
		},
		async preflight(input: PublicSubmit) {
			const publication = enabled();
			if (!publication || bypass(input)) return true;
			const o = {
				owner,
				publication,
				conversationId: input.conversationId,
				intakeId: input.requestId,
				screen: input.viewing?.screen ?? undefined,
			};
			const route = await withRead((read) =>
				classifyConsultation(
					read,
					input.text,
					input.toolchainId === PROJECTS_TOOLCHAIN_ID,
					store.read((db) => c.candidates(db, o, gate)),
					AbortSignal.timeout(routingMs),
				),
			);
			for (const [id, entry] of preflighted)
				if (Date.now() >= entry.expires) preflighted.delete(id);
			if (route.route === "ordinary")
				preflighted.set(input.requestId, {
					fingerprint: attachmentDigest(input),
					publication,
					expires: Date.now() + 90000,
				});
			return route.route === "ordinary";
		},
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
			for (const controller of plans.values()) controller.abort();
			await Promise.allSettled(conversations.values());
		},
	};
}

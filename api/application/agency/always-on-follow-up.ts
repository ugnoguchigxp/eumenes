import { isDeepStrictEqual } from "node:util";
import { planReference } from "./plan-reference";
import type { Database } from "bun:sqlite";
import type { InputContext } from "eumenes-agency";
import type { StepOutcome } from "eumenes-agency/agenda";
import { baseRef } from "../../domains/dialogue";
import { systemContext } from "../../infrastructure/system-context";
import { currentInput, referencedInput } from "./input";
import { scopeControl } from "./initiative-control";
import type { AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import type { FollowUp } from "./background-plan";

// Lifetime of the evidence for a single review, independent of recurring planning.
const REVIEW_LIFETIME_MS = 60 * 60_000;

type Preview = NonNullable<
	ReturnType<NonNullable<AgencyHostDeps["previewWorkInTransaction"]>>
>;
type Review = {
	request: FollowUp;
	at: number;
	generation: number;
	ordinal: number;
	control: string;
	until: number;
	input: InputContext;
	preview: Preview | null;
};

/** All three stages are transient. Only a live user turn opens an opportunity. */
export type FollowUps = {
	source?: string;
	digOnly?: boolean;
	request?: FollowUp;
	pending?: Review;
	reviewing?: Review;
	lines: Map<string, Review>;
};

function preview(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
	request: FollowUp,
	previous?: Preview,
) {
	try {
		return (
			deps.previewWorkInTransaction?.(
				db,
				c.id,
				baseRef(request.sourceId),
				request.intent,
				previous?.candidates.map((c) => c.revisionId),
			) ?? null
		);
	} catch {
		return null;
	}
}

function current(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
	r: Review,
	now: number,
) {
	return (
		now < r.until &&
		r.generation === c.generation &&
		!c.closed.signal.aborted &&
		(r.request.kind !== "time" || c.visible()) &&
		deps.conversation.latestOrdinalInTransaction(db, c.id) === r.ordinal &&
		scopeControl(db, c.id, now).version === r.control &&
		currentInput(deps, db, r.input) &&
		(!r.preview ||
			isDeepStrictEqual(preview(deps, db, c, r.request, r.preview), r.preview))
	);
}

/** Step, timer and status must all present the same clock. The SDK latches an
 * elapsed periodicPlanAt even during a step that can only serve a promise. */
export function planningClock(
	c: AgendaScope,
	at: number,
	host: {
		busy: boolean;
		promisedOnly?: boolean;
		speechStopped?: boolean;
		requestsOnly?: boolean;
	},
) {
	const r = c.follow.pending;
	const immediate =
		c.thinking.note?.pending &&
		!host.busy &&
		!host.promisedOnly &&
		c.backoffUntil <= at &&
		(c.agent.view().quiet.allUntil ?? 0) <= at;
	const periodicPlanAt = immediate ? at : c.thinking.nextAt;
	const reviewAt =
		r &&
		r.generation === c.generation &&
		(r.request.kind !== "time" || c.visible())
			? r.at
			: undefined;
	return {
		...host,
		periodicPlanAt,
		allowDig: !!immediate && (reviewAt === undefined || reviewAt > at),
		...(reviewAt === undefined ? {} : { reviewAt }),
	};
}

/** Called before a step. Remove expired evidence before it can reach the model. */
export function beginReview(deps: AgencyHostDeps, c: AgendaScope, now: number) {
	const f = c.follow;
	delete f.request;
	delete f.reviewing;
	const r = f.pending;
	if (!r && !f.lines.size) return;
	const view = c.agent.view();
	const waiting = view.awaitingUserAnswer;
	const open = new Set(
		view.items
			.filter((i) => i.status === "open" || i.status === "doing")
			.map((i) => i.id),
	);
	deps.store.readSnapshot((db) => {
		if (r && (waiting || !current(deps, db, c, r, now))) delete f.pending;
		for (const [id, line] of f.lines) {
			if (!open.has(id)) f.lines.delete(id);
			else if (!current(deps, db, c, line, now)) {
				c.agent.forget([id]);
				f.lines.delete(id);
			}
		}
	});
}

export function reviewInstructions(
	c: AgendaScope,
	prompt: string,
	now: number,
) {
	const f = c.follow;
	if (!f.source && !f.pending) return;
	const data: {
		refusedLastDig?: unknown;
		nothingToSay?: boolean;
		conversation: { id: string; who: string }[];
		user: { plans?: { id: string }[] };
	} = JSON.parse(prompt);
	if (f.digOnly && (!data.nothingToSay || !c.thinking.note?.pending))
		delete f.source;
	if (data.refusedLastDig) return;
	const last = data.conversation.findLast((s) => s.who === "user")?.id;
	if (
		!last ||
		c.agent.view().awaitingUserAnswer ||
		(f.pending && f.pending.request.sourceId !== last)
	) {
		delete f.pending;
		return;
	}
	const r = f.pending;
	if (r) {
		if (r.at > now)
			return {
				system: systemContext("dialogue.contexts.agency.follow-up-pending", {}),
				prompt: JSON.stringify({ ...data, pending: r.request }),
				waiting: last,
			};
		delete f.pending;
		f.reviewing = r;
		return {
			system: systemContext("dialogue.contexts.agency.follow-up-review", {}),
			prompt: JSON.stringify({
				...data,
				review: {
					...r.request,
					...(r.request.kind === "lookup"
						? {
								candidates: r.preview?.candidates ?? [],
								status: !r.preview
									? "failed"
									: r.preview.candidates.length
										? "found"
										: "empty",
							}
						: {}),
				},
			}),
			review: last,
			unavailable: r.request.kind === "lookup" && !r.preview?.candidates.length,
		};
	}
	if (f.source !== last) return;
	return {
		system: systemContext("dialogue.contexts.agency.follow-up", {}),
		prompt,
		hold: (request: FollowUp) => {
			if (request.sourceId !== last || f.source !== last) return;
			if (
				request.planRef !== null &&
				(request.kind !== "time" ||
					!data.user.plans?.some((p) => p.id === request.planRef))
			)
				return;
			f.request = request;
		},
	};
}

export function trackReview(
	c: AgendaScope,
	out: StepOutcome,
	generation: number,
) {
	const f = c.follow;
	if (f.reviewing) {
		for (const item of out.plan?.added ?? []) f.lines.set(item.id, f.reviewing);
		delete f.reviewing;
	}
	if (generation !== c.generation) return;
	// Only the initial plan and its immediate dig may reserve the same user turn.
	// An overdue idle clock says nothing about whether the turn is new.
	if (f.source && !f.request && out.plan?.call.code === "applied") {
		if (out.plan.trigger === "scheduled" && c.thinking.candidate?.next)
			f.digOnly = true;
		else delete f.source;
	}
	if (
		out.plan?.added.length ||
		out.plan?.dropped.length ||
		out.tickets.length
	) {
		delete f.source;
		delete f.pending;
	}
}

export function reviewLineCurrent(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
	itemId: string,
	now: number,
) {
	const r = c.follow.lines.get(itemId);
	return !r || current(deps, db, c, r, now);
}

/** A separate line's commit, a refused proposal or an unsaved step grants no opportunity. */
export function commitReview(
	deps: AgencyHostDeps,
	c: AgendaScope,
	out: StepOutcome,
	now: number,
	ordinal: number,
	control: string,
) {
	const f = c.follow;
	const request = f.request;
	delete f.request;
	if (
		!request ||
		request.sourceId !== f.source ||
		out.plan?.call.code !== "applied" ||
		out.plan.trigger === "reconsideration" ||
		out.plan.added.length ||
		out.plan.dropped.length ||
		out.plan.rejected.length ||
		out.tickets.length ||
		c.agent.view().awaitingUserAnswer
	)
		return;
	delete f.source;
	if (request.kind === "time" && !c.visible()) return;
	if (c.agent.nextPlanAt(now, planningClock(c, now, { busy: false })) === null)
		return;
	const state = deps.store.readSnapshot((db) => {
		const input = referencedInput(
			deps,
			db,
			[],
			[request.sourceId, ...(request.planRef ? [request.planRef] : [])],
		);
		if (
			!currentInput(deps, db, input) ||
			ordinal !== deps.conversation.latestOrdinalInTransaction(db, c.id)
		)
			return;
		let at = now;
		let found: Preview | null = null;
		if (request.kind === "lookup") {
			found = preview(deps, db, c, request);
			// If an ordinary dig is already due, let it know that the search failed.
			if (!found?.candidates.length && !c.agent.view().planDue) return;
		} else {
			const entry = request.planRef
				? deps.continuity.plans
						.listInTransaction(db)
						.find((p) => "plan:" + planReference(p) === request.planRef)
				: null;
			if (request.planRef && !entry) return;
			// Continuity stores local Japanese time without a zone. A date alone supplies no instant.
			if (entry?.dueAt) {
				if (!entry.dueAt.includes("T")) return;
				at = Date.parse(entry.dueAt + "+09:00");
			} else at = now + 5 * 60_000;
			if (!Number.isFinite(at) || at <= now) return;
		}
		return {
			request,
			at,
			generation: c.generation,
			input,
			until: out.at + REVIEW_LIFETIME_MS,
			preview: found,
			control,
			ordinal,
		};
	});
	if (!state) return;
	if (state.at >= state.until) return;
	f.pending = state;
}

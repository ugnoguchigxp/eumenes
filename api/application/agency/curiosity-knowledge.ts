import {
	feedback,
	visibleDiscoveries,
	discoveryOrigin as origin,
	discoveryControls,
} from "./curiosity-provenance";
import type { Database } from "bun:sqlite";
import {
	sameDiscoveryTarget,
	type DiscoveryContext,
	type DiscoveryPlan,
} from "eumenes-agency/agenda";
import {
	settleInterests,
	type InterestOp,
	type ObsInfo,
} from "eumenes-agency/agenda";
import type {
	Answer,
	Claim,
	Graph,
	Proposal,
	Ref,
	Target,
	World,
	Method,
} from "eumenes-curiosity/graph";
import {
	curiosityStorage,
	discoveryScope,
	discoveryJournal,
	interestAuthority,
	interestRecords,
	readInitiativeControl,
	saveDiscoveryInTransaction,
	saveInterestInTransaction,
	type DiscoveryOrigin,
	type InterestRecord,
	type DiscoveryJournal,
	type DiscoveredQuestion,
} from "../../domains/dialogue";
import { overlap, unitsOf } from "./always-on-recall";
import {
	fingerprint,
	shortRef,
	targetData,
	targetOf,
	type Materials,
	type MaterialObservation,
	type SourceMethod,
} from "./curiosity-material";

export type GraphEngine = typeof import("eumenes-curiosity/graph");
export type Knowledge = {
	graph: Graph;
	journal: DiscoveryJournal;
	questions: DiscoveredQuestion[];
	context: DiscoveryContext;
	interests: InterestRecord[];
	observations: MaterialObservation[];
	methods: SourceMethod[];
	control: string;
	sharing: string;
	stamp: string;
	expired: string[];
	nextAt: number | null;
};
const dateOrder = (a: MaterialObservation, b: MaterialObservation) =>
	b.at - a.at || a.ref.localeCompare(b.ref);
const source = (o: DiscoveryOrigin): Ref => ({ id: o.ref, version: o.version });
const anchor = (o: DiscoveryOrigin): Target => ({
	subject: o.ref,
	predicate: "記録が存在する",
	kind: "boolean",
});
const present = (o: MaterialObservation): Claim => ({
	target: anchor(o),
	value: { kind: "boolean", value: true },
	source: source(o),
	observedAt: o.at,
	origin: "verified",
	proof: o.version,
	...(o.expiresAt !== undefined && { expiresAt: o.expiresAt }),
});
export const handle = (id: string) => shortRef("q", id);

function methodOf(m: SourceMethod): Method {
	const { kind, ...fields } = m.target;
	return {
		id: m.ref,
		version: fingerprint([m.source, m.target, m.cost, m.durationMs]),
		sourceId: m.source.id,
		scope: discoveryScope().scope,
		...fields,
		output: kind,
		kind: "direct",
		permitted: true,
		cost: m.cost,
		origins: m.origins.map((id) => ({ id, version: "1" })),
	};
}

function knowledgeGraph(
	engine: GraphEngine,
	journal: DiscoveryJournal,
	observations: MaterialObservation[],
	methods: SourceMethod[],
	questions: DiscoveredQuestion[],
	at: number,
	control: string,
	previous?: Graph,
) {
	const refs = new Map<string, Ref>();
	function add(r: Ref) {
		if (refs.has(r.id) && refs.get(r.id)!.version !== r.version)
			throw Error("ambiguous_source");
		refs.set(r.id, r);
	}
	for (const o of observations) add(source(o));
	for (const m of methods) {
		add(m.source);
		for (const id of m.origins) add({ id, version: "1" });
	}
	const current = (r: Ref) => refs.get(r.id)?.version === r.version;
	const allowed = questions.filter((q) => q.proposal.basis.every(current));
	const checks = new Set(allowed.flatMap((q) => q.methods));
	// The planner had no available method for this proposition. Reconsider only
	// an exact local capability, never one it declined or an external method.
	const waiting = new Set(
		allowed.filter((q) => q.waitingForLocal).map((q) => q.id),
	);
	for (const m of methods)
		if (
			m.type === "local" &&
			waiting.has(engine.propositionId(discoveryScope(), m.target))
		)
			checks.add(m.ref);
	const liveProofs = new Set(
		observations.filter((o) => o.origin === "check").map((o) => o.version),
	);
	const claims = journal.claims.filter(
		(c) =>
			current(c.source) &&
			liveProofs.has(c.proof) &&
			allowed.some(
				(q) => q.id === engine.propositionId(discoveryScope(), c.target),
			),
	);
	const proposals = allowed.map((q) => q.proposal);
	// The relationship attests only that the open question requires this
	// observation. It supplies no answer, prediction, or fabricated premise.
	const edges: World["edges"] = allowed
		.filter((q) => (q.proposal.alternatives?.length ?? 0) < 2)
		.map((q) => ({
			id: shortRef("requires", [q.id, q.proposal.caseRef]),
			version: "1",
			from: q.proposal.anchor.subject,
			to: handle(q.id),
			relation: "確認に必要な観測",
			source: q.proposal.basis[0]!,
			requires: [{ target: q.proposal.target }],
		}));
	const relations = observations.flatMap((o) =>
		o.worldRelation ? [o.worldRelation] : [],
	);
	edges.push(...relations.map((relation) => relation.edge));
	const conditions = relations.flatMap((relation) =>
		relation.condition ? [relation.condition] : [],
	);
	const scope = discoveryScope();
	const world: World = {
		scope,
		asOf: at,
		coverage: "complete",
		sources: [...refs.values()],
		claims: [...observations.map(present), ...claims, ...conditions],
		methods: methods.filter((m) => checks.has(m.ref)).map(methodOf),
		edges,
		proposals,
		revision: fingerprint([
			control,
			journal.revision,
			[...refs.values()],
			proposals,
			claims,
			edges,
			conditions,
			methods.map((m) => [m.ref, m.cost, m.durationMs]),
			journal.attempts,
		]),
	};
	return engine.reconcileGraph({
		world,
		// Even an open node may contain the old answer in its history.
		// A projection without every proof must rebuild from live evidence.
		...(previous &&
			claims.length === journal.claims.length &&
			previous.sources.every(
				(r) => !r.id.startsWith("world-relation:") || current(r),
			) && { previous }),
		attempts: journal.attempts,
	}).graph;
}

export function readKnowledge(
	db: Database,
	engine: GraphEngine,
	data: Materials,
	at: number,
	flags: {
		experience: boolean;
		share: boolean;
		external: boolean;
		version: string;
	},
): Knowledge | null {
	const permission = readInitiativeControl(db, at);
	if (permission.experience) return null;
	const journal = discoveryJournal(db);
	const raw = [...data.observations, ...feedback(db, data, journal)].sort(
		dateOrder,
	);
	const valid = new Map(raw.map((o) => [o.ref, o]));
	const expired = journal.origins
		.filter((o) => o.version !== valid.get(o.ref)?.version)
		.map((o) => o.ref);
	for (const link of journal.proofs ?? []) {
		if (
			(link.world || (flags.external && link.operation)) &&
			link.output &&
			link.proof !== valid.get(link.output)?.version &&
			!expired.includes(link.output)
		)
			expired.push(link.output);
	}
	const all = interestRecords(db);
	const { stopped, excluded, versions, nextAt } = discoveryControls(
		db,
		at,
		raw,
		all,
	);
	const { observations, questions } = visibleDiscoveries(
		raw,
		journal,
		stopped,
		excluded,
	);
	const live = new Set(observations.map((o) => o.ref));
	const interests = flags.experience
		? all.filter(
				(r) =>
					!stopped.has(r.interest.id) &&
					r.interest.status !== "faded" &&
					r.origins.every((o) => live.has(o.ref)),
			)
		: [];
	const excludedCauses = new Set(
		raw.filter((o) => !live.has(o.ref)).flatMap((o) => o.causes),
	);
	const methods = data.methods.filter(
		(m) =>
			(m.type === "local" || flags.external) &&
			(!m.workRefs || m.workRefs.some((ref) => live.has(ref))) &&
			!m.origins.some((o) => excludedCauses.has(o)),
	);
	const sharing = fingerprint([flags.version, permission.version, ...versions]);
	const control = fingerprint([
		sharing,
		flags,
		[...stopped],
		observations.map((o) => o.ref),
	]);
	const previous =
		expired.length || excluded.size || observations.length !== raw.length
			? undefined
			: curiosityStorage.previous(db, discoveryScope());
	const graph = knowledgeGraph(
		engine,
		journal,
		observations,
		methods,
		questions,
		at,
		control,
		previous,
	);
	const seen = new Set(journal.seen);
	const material = observations.filter((o) => !o.worldRelation);
	const recent = [
		...material.filter((o) => !seen.has(o.ref)),
		...observations.filter((o) => o.worldRelation && !seen.has(o.ref)),
	].slice(0, 5);
	const visible = [...recent, ...material.filter((o) => seen.has(o.ref))].slice(
		0,
		10,
	);
	const focus = new Set(visible.map((o) => o.ref));
	const focusedRelations = visible.flatMap((o) =>
		o.worldRelation ? [o.worldRelation] : [],
	);
	const wanted = unitsOf(recent.map((o) => o.text).join(" "));
	const order = (i: InterestRecord) =>
		overlap(wanted, i.interest.topic + " " + i.interest.reason);
	interests.sort(
		(a, b) =>
			order(b) - order(a) ||
			(b.interest.lastEngagedAt ?? 0) - (a.interest.lastEngagedAt ?? 0),
	);
	const nodes = graph.nodes
		.filter((n) => questions.some((q) => q.id === n.id))
		.sort(
			(a, b) =>
				Number(b.basis.some((r) => focus.has(r.id))) -
					Number(a.basis.some((r) => focus.has(r.id))) ||
				Number(a.status === "settled") - Number(b.status === "settled") ||
				a.id.localeCompare(b.id),
		)
		.slice(0, 8);
	const context: DiscoveryContext = {
		observations: visible.map(
			({ ref, kind, text, at, origin, worldTargets }) => ({
				ref,
				kind,
				text,
				at,
				origin,
				fresh: !seen.has(ref),
				...(worldTargets && { worldTargets }),
			}),
		),
		methods: methods
			.filter(
				(m) =>
					focus.has(m.target.subject) ||
					focusedRelations.some((r) =>
						sameDiscoveryTarget(
							targetData(r.recordTarget),
							targetData(m.target),
						),
					) ||
					m.workRefs?.some((ref) => focus.has(ref)) ||
					m.origins.some((r) => visible.some((o) => o.causes.includes(r))),
			)
			.slice(0, 10)
			.map((m) => ({
				ref: m.ref,
				target: targetData(m.target),
				description: m.description,
			})),
		knowledge: nodes.map((n) => describeQuestion(graph, questions, n)),
		interests: interests.slice(0, 8).map(({ interest: i, exceptions }) => ({
			id: i.id,
			revision: i.revision,
			origin: i.origin,
			status: i.status,
			topic: i.topic,
			reason: i.reason,
			evidence: i.evidence.slice(-4),
			exceptions: exceptions.slice(-2),
		})),
		allowSharing: flags.share && !permission.speech,
	};
	return {
		graph,
		journal,
		questions,
		context,
		interests,
		observations,
		methods,
		control,
		sharing,
		expired,
		nextAt,
		stamp: fingerprint([graph.revision, context, control]),
	};
}

export function describeQuestion(
	graph: Graph,
	questions: DiscoveredQuestion[],
	n: Graph["nodes"][number],
) {
	return {
		ref: handle(n.id),
		target: targetData(n.target),
		status: n.status,
		answers: n.answers.slice(0, 3),
		basis: n.basis.map((b) => b.id).slice(0, 8),
		review: {
			...(questions.find((q) => q.id === n.id) && {
				needed: questions.find((q) => q.id === n.id)!.needed,
			}),
			observations: graph.assessments
				?.flatMap((a) =>
					a.observations
						.filter((o) => o.questionId === n.id)
						.map((o) => ({
							matched: o.matched,
							refuted: o.refuted,
							unknown: o.unknown,
							verification: o.verification,
						})),
				)
				.slice(-2),
			precedents: n.precedents
				?.slice(-2)
				.map((p) => ({ ref: handle(p.questionId), observed: p.observed })),
		},
	};
}
function prediction(value: boolean | string | number, t: Target): Answer {
	if (typeof value === "number")
		return { kind: "number", value, unit: t.unit! };
	if (typeof value === "string") return { kind: "string", value };
	return { kind: "boolean", value };
}
function questionOf(
	engine: GraphEngine,
	state: Knowledge,
	plan: DiscoveryPlan,
	at: number,
): DiscoveredQuestion | null {
	const q = plan.question;
	if (!q) return null;
	const target = targetOf(q.target);
	const id = engine.propositionId(state.graph.scope, target);
	const known = state.graph.nodes.find((n) => n.id === id);
	if (known?.status === "settled" && !known.verification) return null;
	const basis = plan.evidenceRefs.map((id) =>
		source(state.observations.find((o) => o.ref === id)!),
	);
	const anchorRow = state.observations.find((o) => o.ref === basis[0]!.id)!;
	// A World lookup or graph relationship stays bound to the assertion and
	// condition of the read, even when the work report itself is unchanged.
	for (const row of state.observations) {
		const relation = row.worldRelation;
		if (
			relation &&
			sameDiscoveryTarget(q.target, targetData(relation.recordTarget)) &&
			!basis.some((r) => r.id === row.ref) &&
			relation.workRefs.some((ref) => plan.evidenceRefs.includes(ref))
		)
			basis.push(source(row));
	}
	const prior = q.related
		? state.graph.nodes.find((n) => handle(n.id) === q.related)
		: undefined;
	const alternatives = q.alternatives.map((a, i) => ({
		id: "h" + i,
		prediction: prediction(a.prediction, target),
		decision: a.decision,
		decisionId: shortRef("d", a.decision),
	}));
	const caseRef = {
		id: shortRef("case", [id, basis, alternatives]),
		version: "1",
	};
	const compare = prior?.target;
	const sameMetric =
		compare &&
		compare.kind === target.kind &&
		compare.unit === target.unit &&
		compare.condition === target.condition &&
		compare.object === target.object &&
		compare.predicate === target.predicate &&
		!!compare.many === !!target.many;
	const analogyKey = shortRef("metric", [
		target.kind,
		target.unit,
		target.condition,
		target.object,
		target.predicate,
		!!target.many,
	]);
	const proposal: Proposal = {
		target,
		anchor: anchor(anchorRow),
		basis,
		recordedAt: at,
		caseRef,
		alternatives,
		hypothesisIds: alternatives.map((a) => a.id),
		learningKey: shortRef("measure", [target.subject, analogyKey]),
		...(sameMetric && { analogyKey }),
	};
	return {
		id,
		proposal,
		methods: q.methodRefs,
		...(!q.methodRefs.length &&
			!state.methods.some(
				(m) => engine.propositionId(state.graph.scope, m.target) === id,
			) && { waitingForLocal: true as const }),
		gap: q.gap,
		needed: q.needed,
		reason: plan.reason,
		...(prior && { related: prior.id }),
	};
}

function updateInterest(
	db: Database,
	state: Knowledge,
	plan: DiscoveryPlan,
	at: number,
	question: DiscoveredQuestion | null,
) {
	const suggested = plan.interest;
	if (!suggested) return;
	const old = state.interests.find(
		(r) => r.interest.id === suggested.existing?.id,
	);
	if (suggested.existing && !old) throw Error("interest_changed");
	const previous = old?.interest;
	const existing = new Set(old?.origins.flatMap((o) => o.causes));
	const next: DiscoveryOrigin[] = [];
	const history = new Map<string, ObsInfo>();
	const obs = new Map<string, ObsInfo>();
	const describe = (o: DiscoveryOrigin) => ({
		actor: "tool",
		causationId: fingerprint(o.causes),
	});
	for (const o of old?.origins ?? []) history.set(o.ref, describe(o));
	for (const ref of plan.evidenceRefs) {
		const o = state.observations.find((x) => x.ref === ref)!;
		if (!o.causes.length || o.causes.some((c) => existing.has(c))) continue;
		o.causes.forEach((c) => existing.add(c));
		obs.set(ref, describe(o));
		next.push(origin(o));
	}
	// A previous user statement plus a new inference is not a second
	// independent experience with that person.
	if (
		!next.length ||
		(suggested.origin === "user_relation" &&
			!next.some((o) =>
				state.observations.some((r) => r.ref === o.ref && r.origin === "user"),
			))
	)
		return previous;
	const id =
		previous?.id ??
		shortRef("interest", [
			suggested.origin,
			suggested.topic,
			plan.evidenceRefs,
		]);
	const refs = next.map((o) => o.ref);
	const op: InterestOp = previous
		? {
				op: "interest.update",
				id,
				expectedRevision: suggested.existing!.revision,
				status: suggested.status,
				topic: suggested.topic,
				reason: plan.reason,
				evidenceRefs: refs,
			}
		: {
				op: "interest.add",
				localId: id,
				topic: suggested.topic,
				origin: suggested.origin,
				reason: plan.reason,
				evidenceRefs: refs,
				derivedFrom: null,
			};
	const settled = settleInterests({
		interests: state.interests.map((r) => r.interest),
		ops: [op],
		obs,
		history,
		limit: 32,
		seq: state.journal.revision + 1,
		newId: () => id,
	});
	if (settled.rejects.length) return previous;
	const interest = settled.interests.find((i) => i.id === id)!;
	const record: InterestRecord = {
		interest: { ...interest, lastEngagedAt: at },
		origins: [...(old?.origins ?? []), ...next],
		propositions: [
			...new Set([
				...(old?.propositions ?? []),
				...(question ? [question.id] : []),
			]),
		],
		exceptions: [
			...(old?.exceptions ?? []),
			...(suggested.counterexample ? [plan.reason] : []),
		].slice(-6),
	};
	const authority = interestAuthority(db, at, id, record.origins);
	if (
		!authority ||
		saveInterestInTransaction(
			db,
			at,
			record,
			previous?.revision ?? 0,
			authority,
		) !== "saved"
	)
		throw Error("interest_changed");
	return interest;
}

/** Commit interpretation and knowledge together. No execution or outbound action is permitted here. */
export function rememberDiscovery(
	db: Database,
	engine: GraphEngine,
	state: Knowledge,
	plan: DiscoveryPlan,
	at: number,
	experience: boolean,
) {
	if (state.expired.length) throw Error("discovery_stale");
	const journal = structuredClone(state.journal);
	const question = questionOf(engine, state, plan, at);
	const interest = experience && updateInterest(db, state, plan, at, question);
	if (question) {
		if (interest)
			question.interest = { id: interest.id, revision: interest.revision };
		const prior = journal.questions.find(
			(q) =>
				q.id === question.id &&
				q.proposal.caseRef?.id === question.proposal.caseRef?.id,
		);
		if (prior) {
			prior.methods = [...new Set([...prior.methods, ...question.methods])];
			if (!question.waitingForLocal) delete prior.waitingForLocal;
		} else journal.questions.push(question);
		if (question.related && question.proposal.analogyKey)
			for (const q of journal.questions)
				if (q.id === question.related)
					q.proposal.analogyKey = question.proposal.analogyKey;
	}
	const fresh = state.context.observations
		.filter((o) => o.fresh)
		.map((o) => o.ref);
	journal.seen = [...new Set([...journal.seen, ...fresh])];
	const used = new Set([
		...journal.seen,
		...(question?.proposal.basis ?? []).map((r) => r.id),
	]);
	for (const o of state.observations) {
		if (!used.has(o.ref) || journal.origins.some((r) => r.ref === o.ref))
			continue;
		journal.origins.push(origin(o));
	}
	if (plan.share && state.context.allowSharing) {
		const node = state.graph.nodes.find(
			(n) => handle(n.id) === plan.share!.finding,
		);
		if (
			node?.status === "settled" &&
			node.evidence.some((c) =>
				journal.claims.some((k) => k.proof === c.proof),
			) &&
			!journal.opportunities.some((r) => r.id === node.id)
		) {
			journal.opportunities.push({
				id: node.id,
				basis: node.basis,
				whyNow: plan.share.whyNow,
				inputs: plan.evidenceRefs,
				control: state.sharing,
			});
		}
	}
	const revision = saveDiscoveryInTransaction(db, journal);
	const graph = knowledgeGraph(
		engine,
		{ ...journal, revision },
		state.observations,
		state.methods,
		journal.questions.filter(
			(q, i) =>
				i >= state.journal.questions.length ||
				state.questions.includes(state.journal.questions[i]!),
		),
		at,
		state.control,
		state.graph,
	);
	if (question && !graph.nodes.some((n) => n.id === question.id))
		throw Error("question_not_grounded");
	curiosityStorage.save(db, graph);
	return { id: question?.id, interest: interest && interest.id, graph };
}

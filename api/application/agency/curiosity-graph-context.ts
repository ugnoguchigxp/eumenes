import {
	asData,
	sameDiscoveryTarget,
	type DiscoveryContext,
} from "eumenes-agency/agenda";
import type { Graph, Link, Query } from "eumenes-curiosity/graph";
import {
	describeQuestion,
	handle,
	type GraphEngine,
	type Knowledge,
} from "./curiosity-knowledge";
import {
	describeMethod,
	describeObservation,
	targetData,
} from "./curiosity-material";
import {
	searchDiscovery,
	type DiscoveryEmbedding,
} from "./curiosity-retrieval";

function relatedGraph(
	engine: GraphEngine,
	state: Knowledge,
	roots: readonly Query[],
) {
	if (!roots.length || state.graph.coverage !== "complete") return;
	const nodes = new Map<string, Graph["nodes"][number]>();
	const links = new Map<string, Link>();
	let partial = false;
	for (const root of roots) {
		const view = engine.inspectGraph(state.graph, {
			...root,
			maxDepth: 3,
			maxNodes: 12,
		});
		partial ||= view.partial;
		for (const node of view.nodes) {
			if (nodes.has(node.id)) continue;
			if (nodes.size < 16) nodes.set(node.id, node);
			else partial = true;
		}
		for (const link of view.links) {
			if (!nodes.has(link.from) || !nodes.has(link.to)) continue;
			if (links.size < 24) links.set(JSON.stringify(link), link);
			else partial = true;
		}
	}
	if (!links.size) return;
	const touched = new Set(
		[...links.values()].flatMap((link) => [link.from, link.to]),
	);
	return {
		partial,
		nodes: [...nodes.values()]
			.filter((n) => touched.has(n.id))
			.map((n) => ({
				ref: handle(n.id),
				target: targetData(n.target),
				status: n.status,
				answers: n.answers.slice(0, 2),
			})),
		links: [...links.values()],
	};
}

function worldRoots(state: Knowledge, refs: ReadonlySet<string>): Query[] {
	const subjects = new Set<string>();
	const fresh = state.observations.filter((o) => refs.has(o.ref));
	const conversations = new Set(fresh.flatMap((o) => o.conversationIds));
	const priorWork = state.observations.filter(
		(o) =>
			!refs.has(o.ref) &&
			o.worldTargets?.length &&
			o.conversationIds.some((id) => conversations.has(id)),
	);
	for (const o of [...fresh, ...priorWork]) {
		for (const entity of o.worldTargets ?? []) subjects.add(entity.subject);
		if (o.worldRelation) subjects.add(o.worldRelation.edge.from);
	}
	// A new World read retains the focus of the relation it was derived from.
	for (const proof of state.journal.proofs ?? []) {
		if (!proof.output || !refs.has(proof.output)) continue;
		for (const o of state.observations)
			if (o.worldRelation && proof.inputs.includes(o.ref))
				subjects.add(o.worldRelation.edge.from);
	}
	return [...subjects].slice(0, 5).map((entity) => ({ entity }));
}

function bindGraphInput(
	input: DiscoveryContext,
	state: Knowledge,
	view: NonNullable<ReturnType<typeof relatedGraph>>,
) {
	const sources = new Map(
		state.observations.flatMap((o) =>
			o.worldRelation
				? [
						[
							o.worldRelation.edge.id,
							{ observation: o, relation: o.worldRelation },
						] as const,
					]
				: [],
		),
	);
	const observations = new Map(input.observations.map((o) => [o.ref, o]));
	const methods = new Map(input.methods.map((m) => [m.ref, m]));
	const worldMethods = state.methods
		.filter((m) => m.type === "local" && m.world)
		.map(describeMethod);
	const links = view.links.map(({ from, to, kind, equals, state, via }) => {
		const link = { from: handle(from), to: handle(to), kind, equals, state };
		const source = via && sources.get(via);
		if (!source) return link;
		const { observation, relation } = source;
		if (!observations.has(observation.ref)) {
			if (observations.size >= input.observations.length + 3) return link;
			observations.set(
				observation.ref,
				describeObservation(observation, false),
			);
		}
		const target = targetData(relation.recordTarget);
		const methodRefs = [];
		for (const method of worldMethods) {
			if (!sameDiscoveryTarget(method.target, target)) continue;
			if (!methods.has(method.ref) && methods.size >= 10) continue;
			methods.set(method.ref, method);
			methodRefs.push(method.ref);
		}
		return {
			...link,
			sourceRef: observation.ref,
			...(methodRefs.length && { methodRefs }),
		};
	});
	return {
		...input,
		observations: [...observations.values()],
		methods: [...methods.values()],
		relations: { ...view, links },
	};
}

export async function discoveryInput(
	state: Knowledge,
	signal: AbortSignal,
	embedding?: DiscoveryEmbedding,
) {
	const { context, graph } = state;
	const fresh = context.observations.filter((o) => o.fresh);
	const text = fresh
		.map((o) => o.text)
		.join(" ")
		.slice(0, 2400)
		.trim();
	const listed = new Map(graph.nodes.map((n) => [n.id, n]));
	const live = new Map(state.observations.map((o) => [o.ref, o.version]));
	const questions = state.questions.filter(
		(q) =>
			listed.has(q.id) &&
			q.proposal.basis.every((b) => live.get(b.id) === b.version),
	);
	const byQuestion = new Map(questions.map((q) => [q.id, q]));
	const relationshipSources = new Map(
		state.observations.flatMap((o) =>
			o.worldRelation ? [[o.ref, o.worldRelation.name] as const] : [],
		),
	);
	const byRelationship = new Map(
		graph.nodes.flatMap((node) => {
			const evidence = node.evidence.find((e) =>
				relationshipSources.has(e.source.id),
			);
			return evidence
				? [[node.id, relationshipSources.get(evidence.source.id)!] as const]
				: [];
		}),
	);
	for (const { from, to, via } of graph.links) {
		const name = via && relationshipSources.get(via);
		if (!name) continue;
		if (!byRelationship.has(from)) byRelationship.set(from, name);
		if (!byRelationship.has(to)) byRelationship.set(to, name);
	}
	const { createSearchIndex } = await import("eumenes-curiosity/search");
	const engine = await import("eumenes-curiosity/graph");
	signal.throwIfAborted();
	const roots = worldRoots(state, new Set(fresh.map((o) => o.ref)));
	let search: "fulltext" | "hybrid" | undefined;
	let knowledge = context.knowledge;
	if (text && (byQuestion.size || byRelationship.size)) {
		const index = createSearchIndex(graph, (n) => {
			const q = byQuestion.get(n.id);
			return q ? q.reason + " " + q.needed : byRelationship.get(n.id);
		});
		const lexical = await index.search({ mode: "fulltext", text, limit: 16 });
		const semantic =
			embedding && graph.coverage === "complete"
				? await semanticSearch()
				: null;
		search = semantic ? "hybrid" : "fulltext";
		const hits = [...(semantic?.hits ?? []), ...lexical.hits];
		const ids = [
			...new Set(
				hits
					.map((n) => n.id)
					.filter((id) => byQuestion.has(id) || byRelationship.has(id)),
			),
		];
		roots.push(...ids.slice(0, 3).map((id) => ({ id })));
		const ranked = ids
			.filter((id) => byQuestion.has(id))
			.map((id) => describeQuestion(graph, questions, listed.get(id)!));
		const entries = new Map(
			[...ranked, ...context.knowledge].map((n) => [n.ref, n]),
		);
		knowledge = [...entries.values()].slice(0, 8);

		function semanticSearch() {
			// Query text is transient. Embed bounded records of questions without
			// their free-form planning rationale or provenance history.
			const ids = new Set(
				[
					...lexical.hits
						.map((node) => node.id)
						.filter((id) => byQuestion.has(id) || byRelationship.has(id)),
					...byQuestion.keys(),
					...byRelationship.keys(),
				].slice(0, 64),
			);
			const nodes = graph.nodes.filter((n) => ids.has(n.id));
			const view = { ...graph, nodes };
			return searchDiscovery(
				createSearchIndex(
					view,
					(n) => byQuestion.get(n.id)?.needed ?? byRelationship.get(n.id),
				),
				view,
				state.control,
				text,
				embedding!,
				signal,
			);
		}
	}
	signal.throwIfAborted();
	const view = relatedGraph(
		engine,
		state,
		knowledge.length && !roots.length
			? graph.nodes
					.filter((n) =>
						knowledge.slice(0, 3).some((k) => k.ref === handle(n.id)),
					)
					.map((n) => ({ id: n.id }))
			: roots,
	);
	const input: DiscoveryContext = { ...context, knowledge };
	// The engine validates the full existing prompt budget. Fit graph details
	// inside the spare space so a large graph cannot delay the regular turn.
	const offered = view && bindGraphInput(input, state, view);
	const withGraph =
		offered &&
		asData(offered.relations).length <= 7000 &&
		asData(offered).length <= 32000
			? offered
			: undefined;
	return {
		input: withGraph ?? input,
		relations: withGraph?.relations,
		search,
	};
}

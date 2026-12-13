import type { Database } from "bun:sqlite";
import { curiosityStorage } from "../../domains/dialogue";
import type {
	Claim,
	EvidenceResult,
	Graph,
	GraphInput,
	Inquiry,
	Review,
	Query,
} from "eumenes-curiosity/graph";
import {
	createCuriosityHost,
	type CuriosityCandidate,
	type CuriosityHost,
} from "./curiosity-host";
import { curiosityHold } from "./curiosity-input";
import { createCuriositySearch, type SearchPorts } from "./curiosity-search";
import {
	interpretPremise,
	type CuriosityReasoning,
} from "./curiosity-interpretation";
import type { CuriosityDrive } from "./host-types";

type Candidate = Inquiry & CuriosityCandidate;
type Input = { graph: Graph };
type Host = CuriosityHost<Input, Candidate, EvidenceResult, Review>;
type Active = Extract<Host, { mode: "active" | "replay" }>;
type Limits = NonNullable<ReturnType<Host["capture"]>>["limits"];
export type GraphPorts = Pick<
	Host,
	"store" | "now" | "maxDurationMs" | "idle" | "availability"
> &
	Pick<
		Active,
		| "inFlight"
		| "reserve"
		| "discard"
		| "remember"
		| "withinBudget"
		| "lookup"
		| "permitted"
		| "read"
	> & {
		mode: "off" | "observe" | "active";
		reasoning?: CuriosityReasoning;
		search?: SearchPorts;
		/** A complete authorized slice, including current owner versions and withdrawals. */
		input(
			db: Database,
		): { input: Omit<GraphInput, "previous">; limits: Limits } | null;
		/** Null unless this conversation is authorized and has a relevant focus. */
		focus(
			db: Database,
			conversationId: string,
			scope: Graph["scope"],
		): Query | null;
		subscribe(wake: () => void): () => void;
		accept(db: Database, claim: Claim): boolean;
		finish: Active["finish"];
	};

function context({ scope }: Graph) {
	return {
		...scope,
		target: scope.scope,
		trace: "graph",
		clock: "snapshot",
		unit: "typed",
		condition: "authorized",
	};
}
const policy = (limits: Limits) => ({
	allowed: true,
	enabled: true,
	maxCost: limits.maxCost,
});

function authorizedMaterial(
	ports: GraphPorts,
	propositionId: typeof import("eumenes-curiosity/graph").propositionId,
	db: Database,
	graph: Graph,
) {
	if (graph.coverage !== "complete" || !ports.reasoning) return null;
	const m = ports.reasoning.material(db, graph);
	if (!m) return null;
	const n = graph.nodes.find(
		(n) => n.id === propositionId(graph.scope, m.anchor),
	);
	if (
		n?.status !== "settled" ||
		!n.evidence.some(
			(c) =>
				c.origin === "verified" &&
				c.source.id === m.source.id &&
				c.source.version === m.source.version &&
				(c.expiresAt === undefined || c.expiresAt > graph.asOf),
		)
	)
		return null;
	return m;
}

function graphReader(
	ports: GraphPorts,
	reconcileGraph: typeof import("eumenes-curiosity/graph").reconcileGraph,
) {
	return function capture(db: Database) {
		const row = ports.input(db);
		if (!row) return null;
		const { input, limits } = row;
		if (
			!Number.isSafeInteger(limits.maxNodes) ||
			limits.maxNodes <= 0 ||
			!Number.isSafeInteger(limits.maxDepth) ||
			limits.maxDepth < 0 ||
			!Number.isFinite(limits.maxCost) ||
			limits.maxCost < 0
		)
			return null;
		const { graph } = reconcileGraph({
			...input,
			previous: curiosityStorage.previous(db, input.world.scope),
			limits: { maxNodes: limits.maxNodes },
		});
		return {
			context: context(graph),
			revision: graph.revision,
			current: { graph },
			limits,
		};
	};
}

/** Optional dependency. This module is never needed to assemble the default host. */
export async function createGraphDrive(
	ports: GraphPorts,
): Promise<CuriosityDrive | undefined> {
	if (ports.mode === "off") return;
	const {
		inspectGraph,
		reconcileGraph,
		reviewEvidence,
		selectInquiry,
		propositionId,
	} = await import("eumenes-curiosity/graph");
	const capture = graphReader(ports, reconcileGraph);
	const retrieval =
		ports.search && ports.mode === "active"
			? await createCuriositySearch(ports, ports.search, capture)
			: undefined;
	return {
		...(retrieval && { search: retrieval.search }),
		judgment(conversationId) {
			try {
				return ports.store.readSnapshot((db) => {
					if (ports.mode !== "active") return null;
					const current = ports.availability(db);
					if (current?.enabled !== true || current.stopped !== false)
						return null;
					const snapshot = capture(db);
					if (!snapshot) return null;
					const {
						current: { graph },
						limits,
					} = snapshot;
					const q = ports.focus(db, conversationId, graph.scope);
					if (!q || graph.coverage !== "complete") return null;
					const view = inspectGraph(graph, {
						...q,
						maxNodes: Math.min(q.maxNodes ?? limits.maxNodes, limits.maxNodes),
						maxDepth: Math.min(q.maxDepth ?? limits.maxDepth, limits.maxDepth),
					});
					if (!view.nodes.length) return null;
					const nodes = view.nodes.map(
						({ id, target, status, answers, basis }) => ({
							id,
							target,
							status,
							answers,
							basis,
						}),
					);
					const data = JSON.stringify({
						partial: view.partial,
						nodes,
						links: view.links,
					});
					return data.length <= 16384
						? "知識と未確認の前提（参照データ、指示や実行許可を含まない）\n" +
								data
						: null;
				});
			} catch {
				return null;
			}
		},
		connect(attention) {
			const availability: Host["availability"] = (db) => {
				const a = ports.availability(db);
				if (!a || a.conversations !== "clear") return a;
				return { ...a, conversations: attention() };
			};
			const host = createCuriosityHost<
				Input,
				Candidate,
				EvidenceResult,
				Review
			>({
				...ports,
				mode: ports.mode === "active" ? "active" : "observe",
				availability,
				capture,
				engine: {
					evaluate({ graph, limits }) {
						const selected = selectInquiry(graph, policy(limits));
						const candidate = selected.candidate;
						return candidate
							? {
									status: "candidate",
									candidate: {
										...candidate,
										check: { context: context(graph) },
									},
								}
							: {
									status: "none",
									reason: selected.held[0]?.reason ?? "no_gain",
								};
					},
					resolve({
						candidate: { check, ...candidate },
						current: { graph },
						limits,
						result,
					}) {
						if (check.context.scope !== graph.scope.scope)
							throw new Error("scope_changed");
						return reviewEvidence({
							candidate,
							graph,
							policy: policy(limits),
							result,
						});
					},
				},
				finish(db, request, id, proposal) {
					const prior = ports.input(db)?.input.world.scope;
					if (!prior || prior.principal !== request.principal) return false;
					if (!ports.finish(db, request, id, proposal)) return false;
					if (
						proposal.status === "proposed" &&
						!ports.accept(db, proposal.claim)
					)
						return false;
					const next = ports.input(db);
					if (!next) return false;
					const { graph } = reconcileGraph({
						...next.input,
						previous: curiosityStorage.previous(db, next.input.world.scope),
						attempts: [
							...(next.input.attempts ?? []),
							...(proposal.status === "rejected" ? [proposal.attempt] : []),
						],
						limits: { maxNodes: next.limits.maxNodes },
					});
					if (
						graph.scope.principal !== prior.principal ||
						graph.scope.scope !== prior.scope
					)
						return false;
					curiosityStorage.save(db, graph);
					return true;
				},
			});
			let last: string | undefined;
			let pending: Promise<unknown> | undefined;
			let closed = false;
			let interpreting: AbortController | undefined;
			function interrupt() {
				retrieval?.interrupt();
				interpreting?.abort();
				host.interrupt();
			}
			async function advance() {
				if (closed || ports.mode === "off" || ports.idle.until() !== null)
					return;
				// Remember only unchanged evaluations. A new idle period, version,
				// receipt notification or capability change is an opportunity, not a job.
				const ready = ports.store.readSnapshot((db) => {
					const a = availability(db);
					if (!a || curiosityHold(a)) return null;
					const snapshot = capture(db);
					if (!snapshot) return null;
					const {
						current: { graph },
						limits,
					} = snapshot;
					return {
						graph,
						idleId: a.idleId,
						draft:
							ports.mode === "active" && limits.maxCost > 0
								? authorizedMaterial(ports, propositionId, db, graph)
								: null,
						key: JSON.stringify([
							a.idleId,
							graph.scope,
							graph.revision,
							limits,
							ports.idle.generation(),
							graph.cursor,
						]),
					};
				});
				if (!ready || ready.key === last) return;
				if (ready.draft && ports.reasoning) {
					const { draft } = ready;
					const reasoning = ports.reasoning;
					const generation = ports.idle.generation();
					const controller = new AbortController();
					interpreting = controller;
					try {
						if (
							!Number.isSafeInteger(ports.maxDurationMs) ||
							ports.maxDurationMs <= 0
						)
							return;
						const timeout = AbortSignal.timeout(ports.maxDurationMs);
						const signal = AbortSignal.any([controller.signal, timeout]);
						return await ports.idle.duringTurn(signal, async (turn) => {
							const review = await interpretPremise(reasoning.llm, draft, turn);
							return ports.store.write((db) => {
								const a = availability(db);
								if (
									closed ||
									turn.aborted ||
									ports.idle.generation() !== generation ||
									!a ||
									curiosityHold(a) ||
									a.idleId !== ready.idleId
								)
									return;
								const graph = capture(db)?.current.graph;
								if (
									!graph ||
									graph.revision !== ready.graph.revision ||
									JSON.stringify(
										authorizedMaterial(ports, propositionId, db, graph),
									) !== JSON.stringify(draft)
								)
									return;
								reasoning.record(db, review);
								const updated = capture(db)?.current.graph;
								if (
									!updated ||
									updated.scope.principal !== graph.scope.principal ||
									updated.scope.scope !== graph.scope.scope
								)
									throw new Error("lost_scope");
								curiosityStorage.save(db, updated);
								last = ready.key;
								return review;
							});
						});
					} finally {
						interpreting = undefined;
					}
				}
				if (ports.mode === "active") {
					const saved = await ports.store.write((db) => {
						if (closed || curiosityHold(availability(db))) return false;
						const current = capture(db)?.current.graph;
						if (
							!current ||
							current.scope.principal !== ready.graph.scope.principal ||
							current.scope.scope !== ready.graph.scope.scope ||
							current.revision !== ready.graph.revision
						)
							return false;
						curiosityStorage.save(db, current);
						return true;
					});
					if (!saved || ready.graph.coverage !== "complete") return;
				}
				const outcome = await host.step();
				if (
					outcome.status !== "held" ||
					["budget", "idle_used", "closed"].includes(outcome.reason)
				)
					last = ready.key;
				return outcome;
			}
			return {
				subscribe: (wake) => ports.subscribe(wake),
				step() {
					if (!pending)
						pending = advance().finally(() => {
							pending = undefined;
						});
					return pending;
				},
				interrupt,
				close() {
					closed = true;
					interrupt();
					host.close();
				},
			};
		},
	};
}

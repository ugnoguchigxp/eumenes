import type { Database } from "bun:sqlite";
import { decideDiscovery, type DiscoveryPlan } from "eumenes-agency/agenda";
import type { LlmPort } from "eumenes-agency";
import { getLogger } from "../../infrastructure/logger";
import type { BackgroundAdoption } from "./background-adoption";
import type { DrivePorts } from "./curiosity-drive";
import { discoveryInput } from "./curiosity-graph-context";
import {
	handle,
	rememberDiscovery,
	type GraphEngine,
	type Knowledge,
} from "./curiosity-knowledge";
import type { CuriosityDrive } from "./host-types";

const log = getLogger("agency");

type Thought = Parameters<CuriosityDrive["connect"]>[1];

function indicateDecision(
	state: Knowledge,
	plan: DiscoveryPlan,
	saved: ReturnType<typeof rememberDiscovery>,
	view: Awaited<ReturnType<typeof discoveryInput>>,
	signal: AbortSignal,
	thought: Thought,
) {
	const question = saved.id && handle(saved.id);
	const graphBased =
		question &&
		view.relations?.links.some(
			(link) =>
				(link.kind === "requires" && link.to === question) ||
				("sourceRef" in link &&
					!!link.sourceRef &&
					plan.evidenceRefs.includes(link.sourceRef)),
		);
	const checkInputs = (state.journal.proofs ?? []).filter(
		(proof) => proof.output && plan.evidenceRefs.includes(proof.output),
	);
	log.info("agency.curiosity_decision", {
		subjectId: question,
		count: view.relations?.links.length ?? 0,
		kind: graphBased ? "relationship" : "discovery",
		retrieval: view.search,
		hitCount: checkInputs.length,
	});
	for (const proof of checkInputs)
		log.info("agency.curiosity_check_used", {
			subjectId: handle(proof.question),
			stepId: question,
			kind: proof.world ? "world" : "original",
		});
	if (!signal.aborted && (question || checkInputs.length))
		thought?.(
			[
				...new Set(
					state.observations
						.filter((o) => plan.evidenceRefs.includes(o.ref))
						.flatMap((o) => o.conversationIds),
				),
			],
			checkInputs.length ? "check" : "plan",
			checkInputs.length
				? "原典の照合結果から次に確かめることを考えました"
				: "分かっていることを照らし合わせ、確かめる問いを選びました",
		);
}

export async function runDiscoveryDecision(input: {
	ports: DrivePorts;
	state: Knowledge;
	engine: GraphEngine;
	flags: { read: boolean; record: boolean; experience: boolean };
	llm: LlmPort;
	adoption: BackgroundAdoption | undefined;
	current(db: Database): Knowledge | undefined;
	deadline: number;
	turn: AbortSignal;
	thought: Thought;
}) {
	const {
		ports,
		state,
		flags,
		llm,
		adoption,
		current,
		deadline,
		turn,
		thought,
	} = input;
	const { store, now, embedding } = ports;
	const route =
		embedding && flags.read && flags.experience
			? store.readSnapshot(embedding.route)
			: null;
	const view = await discoveryInput(
		state,
		turn,
		embedding && route
			? {
					store,
					route,
					embed: embedding.embed,
					current: (db) => embedding.route(db) === route && !!current(db),
				}
			: undefined,
	);
	const skipped = (reason: string) =>
		log.info("agency.curiosity_decision_skipped", {
			reason,
			count: view.relations?.links.length ?? 0,
			retrieval: view.search,
		});
	if (!store.readSnapshot(current)) {
		skipped("changed_before_inference");
		return;
	}
	const plan = await decideDiscovery(llm, view.input, turn);
	if (!plan || turn.aborted || now() >= deadline) {
		skipped(!plan ? "plan_not_valid" : "cancelled_or_expired");
		return;
	}
	if (!flags.record) {
		if (store.readSnapshot(current)) ports.observe?.(plan);
		return;
	}
	const saved = await store.write((db) => {
		const live = current(db);
		if (!live || now() >= deadline) return "changed_before_adoption" as const;
		if (adoption && !adoption.acceptInTransaction(db))
			return "receipt_not_current" as const;
		return rememberDiscovery(
			db,
			input.engine,
			live,
			plan,
			now(),
			flags.experience,
		);
	});
	if (typeof saved === "string") {
		skipped(saved);
		return;
	}
	adoption?.markCommitted();
	indicateDecision(state, plan, saved, view, turn, thought);
	return saved;
}

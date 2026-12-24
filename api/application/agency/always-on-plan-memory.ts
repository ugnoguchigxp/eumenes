import type { Database } from "bun:sqlite";
import type { InputContext } from "eumenes-agency";
import type { StepOutcome } from "eumenes-agency/agenda";
import { getLogger } from "../../infrastructure/logger";
import {
	planMemoryInTransaction,
	userWordsOf,
	type PlanMemory,
} from "./always-on-recall";
import type { AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";
import { noteInputsCurrent } from "./note-provenance";

const log = getLogger("agency");

export function changedPlanMemory(
	deps: AgencyHostDeps,
	db: Database,
	c: AgendaScope,
	generation: string,
	now: number,
) {
	if (!c.planMemory || c.planMemory.generation === generation) return null;
	return {
		c,
		input: planMemoryInTransaction(deps, db, userWordsOf(c), now, generation)
			.input,
	};
}

/** Only a change in what this plan can read is news. Further commits can update it before that plan reads. */
export function notifyPlanMemory({
	c,
	input,
}: {
	c: AgendaScope;
	input: PlanMemory;
}) {
	const changed = c.planMemory?.version !== input.version;
	c.planMemory = input;
	if (!changed || c.memoryPlanPending) return null;
	c.memoryPlanPending = true;
	log.info("agency.plan_requested", {
		subjectId: c.id,
		reason: "memory_changed",
	});
	return c;
}

export function memoryInputCurrent(
	deps: AgencyHostDeps,
	db: Database,
	input: InputContext,
) {
	const facts = input.sources.filter((r) => r.startsWith("agent-record:"));
	if (
		facts.length &&
		deps.memory.referenceInputs?.staleInTransaction(db, facts).length !== 0
	)
		return false;
	if (!input.complete || !noteInputsCurrent(deps, db, input.sources))
		return false;
	const ids = input.sources
		.filter((ref) => ref.startsWith("memory:"))
		.map((ref) => ref.slice(7));
	return !ids.length || deps.memory.marksInTransaction(db, ids).size === 0;
}

/** Pair a pending decision with the versions the model read, including a draft made before its speech slot opens. */
export function keepDecisionInputs(c: AgendaScope, out: StepOutcome) {
	if (c.stepMemory.plan)
		for (const item of out.plan?.added ?? [])
			c.planInputs.set(item.id, c.stepMemory.plan);
	if (out.compose?.call.changed) {
		if (c.stepMemory.compose)
			c.draftInput = {
				itemId: out.compose.itemId,
				input: c.stepMemory.compose,
				selfCurrent: c.stepSelf,
			};
		else delete c.draftInput;
	}
	c.stepMemory = {};
	delete c.stepSelf;
	if (c.planInputs.size) {
		const open = new Set(
			c.agent
				.view()
				.items.flatMap((i) =>
					i.status === "open" || i.status === "doing" ? [i.id] : [],
				),
		);
		for (const itemId of c.planInputs.keys())
			if (!open.has(itemId)) c.planInputs.delete(itemId);
	}
}

export function adoptedSpeechInput(
	deps: AgencyHostDeps,
	db: Database,
	context: InputContext,
	inputs: readonly InputContext[] = [],
): InputContext {
	if (!inputs.length) return context;
	if (inputs.some((input) => !memoryInputCurrent(deps, db, input)))
		throw new Error("agency_reference_stale");
	return {
		...context,
		sources: [
			...new Set([
				...context.sources,
				...inputs.flatMap((input) => input.sources),
			]),
		],
	};
}

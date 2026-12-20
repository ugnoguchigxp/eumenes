import type { AgendaRecords } from "eumenes-agency/agenda";
import type { InputContext } from "eumenes-agency";
import { baseRef } from "../../domains/dialogue";
import { sha256Hex } from "../../infrastructure/digest";
import { memoryInputCurrent } from "./always-on-plan-memory";
import { planMemoryInTransaction, recordsFor } from "./always-on-recall";
import type { AgendaScope } from "./always-on-scope";
import { agendaSettingsKey } from "./always-on-settings";
import type { AgencyHostDeps } from "./host-types";
import { referencedInput } from "./input";
import { workObservation } from "./work-observation";

type Ref = { id: string };
type PlanData = {
	user: { memory: Ref[]; plans?: Ref[]; goals?: Ref[]; conflicts?: Ref[] };
	conversation: Ref[];
	notes: Ref[];
	researching: { text: string; secAgo: number } | null;
	agenda: Ref[];
};

const digest = (value: unknown) => sha256Hex(JSON.stringify(value));

/** Match what reached the planner, excluding only the changing clock and its own scheduling hints. */
function planEvidenceKey(c: AgendaScope, data: PlanData, evidence: Evidence) {
	const inputs = { ...data } as Record<string, unknown>;
	for (const field of [
		"now",
		"lastFocus",
		"inConversation",
		"nothingToSay",
		"quiet",
		"declinedRecently",
		"pending",
		"review",
	])
		delete inputs[field];
	if (c.finding)
		inputs.agenda = data.agenda.filter((item) => item.id !== c.finding?.itemId);
	if (data.researching) {
		const { secAgo: _elapsed, ...research } = data.researching;
		inputs.researching = research;
	}
	return digest([inputs, evidence.version, evidence.input.sources]);
}

export type Evidence = {
	input: InputContext;
	version: string;
};

export const recordVersion = (records: AgendaRecords) => digest(records);

type Materials = {
	memory?: string;
	records?: string;
	work?: string;
	diagnostic?: string;
	screen: string | null;
	understanding?: string | null;
};

function version(
	deps: AgencyHostDeps,
	c: AgendaScope,
	materials: Materials,
	view = c.agent.view(),
) {
	return digest([
		c.generation,
		c.forgetSeq,
		agendaSettingsKey(deps.settings.get()),
		view.said.map(({ id }) => id),
		c.notes.map((n) => [n.id, n.ticketId, n.title, n.summary, n.at]),
		materials.memory,
		materials.records,
		materials.work,
		materials.diagnostic,
		materials.screen,
		materials.understanding,
	]);
}

/** Keep references and version stamps only. The screen, records and work can change without a new utterance. */
export function captureEvidence(
	deps: AgencyHostDeps,
	c: AgendaScope,
	data: PlanData,
	screen: string | null,
	understanding?: string | null,
) {
	const { user } = data;
	const refs = [
		data.notes,
		user.memory,
		user.plans,
		user.goals,
		user.conflicts,
	].flatMap((group) => group?.map(({ id }) => id) ?? []);
	const evidence = {
		input: deps.store.read((db) => {
			// Compare the displayed message revisions, including replies with no inference run.
			// This memo never provides provenance for an action or a line of speech.
			const messages = deps.memory.referenceInputs?.captureInTransaction(
				db,
				{
					messageIds: data.conversation.map(({ id }) => baseRef(id)),
				},
				false,
			);
			const rest = referencedInput(deps, db, c.notes, refs);
			return {
				complete: messages?.complete === true && rest.complete,
				sources: [...(messages?.sources ?? []), ...rest.sources],
			};
		}),
		version: version(deps, c, {
			memory: c.planMemory?.version,
			records: c.thinking.records,
			work: c.stepWork?.digest,
			diagnostic: c.stepDiagnostic?.digest,
			screen,
			understanding,
		}),
	};
	return { key: planEvidenceKey(c, data, evidence), evidence };
}

export function evidenceCurrent(
	deps: AgencyHostDeps,
	c: AgendaScope,
	evidence: Evidence,
	at: number,
) {
	if (!evidence.input.complete) return false;
	const view = c.agent.view();
	const words = view.said.filter((s) => s.who === "user").map((s) => s.text);
	const current = deps.store.read((db) => {
		if (!memoryInputCurrent(deps, db, evidence.input)) return null;
		return {
			memory: planMemoryInTransaction(deps, db, words, at).input.version,
			work: workObservation(deps, db, c)?.digest,
			diagnostic: deps.backgroundDiagnostic?.(db, c.id)?.digest,
			screen: deps.screenWorkInTransaction?.(db, c.id) ?? null,
		};
	});
	if (!current) return false;
	const understanding = deps.curiosity?.findingInTransaction
		? null
		: deps.curiosity?.judgment(c.id);
	const records = recordVersion(recordsFor(deps, { purpose: "plan" }, words));
	return (
		evidence.version ===
		version(deps, c, { ...current, records, understanding }, view)
	);
}

import type { Database } from "bun:sqlite";
import { systemContext } from "../../../infrastructure/system-context";
import { agentSystemMessage, toolResultMessage } from "../../inference";
import type { GuidanceLanguage, Run, SpecialistSet } from "../contracts";
import { guidanceNoticeSchema } from "../contracts/specialist";
import { byId, sessionById, type SessionRecord } from "../repository";
import type { DialogueDeps } from "./context";
import {
	agentPolicy,
	documentTools,
	documentView,
	type AgentPolicy,
} from "./specialist-agent";
import { viewedSpecialistTarget } from "./specialist-context";
import { sentScreenFactsInTransaction } from "./resource-context";
import { sessionCourse, specialistTurnMessages } from "./specialist-memory";
import {
	observationExcerpt,
	specialistObservation,
} from "./specialist-notices";
import { structuredSpecialistControl } from "./specialist-output";
import { specialistControl } from "./specialist-prompt";
import { conversationPersona } from "./context-system";
import { specialistReadTools, type SpecialistReadTool } from "./executor-read";
import { readToolParameters } from "../../capabilities";
import { turnRefusal } from "./specialist-core";
import {
	materialReadTool,
	specialistHandoffContext,
	specialistHandoffMaterials,
} from "./specialist-handoff-context";
import type { TurnInput } from "./specialist-turn";
import { observedTextTurn } from "./specialist-turn-observer";
import { observedSpecialistActionSchema } from "./specialist-action";

/** The specialist's own words for its read tools: it has no `## Memory` nor `今:` (§4.2). */
const READ_DESCRIPTIONS: Record<SpecialistReadTool, string> = {
	read_memory: systemContext(
		"dialogue.contexts.specialist-turn.read-memory",
		{},
	),
	read_history: systemContext(
		"dialogue.contexts.specialist-turn.read-history",
		{},
	),
};
const readToolDefinition = (name: SpecialistReadTool) => ({
	id: name,
	description: READ_DESCRIPTIONS[name],
	inputSchema: readToolParameters(name),
});

/**
 * The conversation agent's identity and speaking rules (the same settings: name, persona, the user's name), so the
 * specialist is the same agent to the user (spec dedicated-agents-shared-memory 2026-12-09 §4.8). No emotion rules.
 */
function sharedPersona(deps: DialogueDeps, tx: Database): string {
	const persona = deps.larm.snapshotInTransaction?.(tx).general ?? {
		agentName: "",
		userName: "",
		persona: "butler" as const,
	};
	const own = conversationPersona(persona);
	const speaking = [
		deps.conversationAgent.system().spokenReplyStyle,
		systemContext("dialogue.contexts.system.talk-speaking", {
			style: own.style,
		}),
	].filter((part): part is string => !!part);
	return `## Role\n${own.role}\n\n## Speaking\n${speaking.join("\n")}`;
}

const HOST_EVENT_NOTICE = systemContext(
	"dialogue.contexts.specialist-turn.host-observation",
	{},
);

/**
 * The session's work document for this turn, read as its canonical text: whole, or an outline (then the agent
 * gets doc.view to read lines). Null when the binding names none or it cannot be read.
 */
function turnDocument(
	port: NonNullable<DialogueDeps["specialist"]>,
	set: SpecialistSet,
	workRef: string,
	policy: AgentPolicy,
	tx: Database,
) {
	const declared = set.agent.document;
	const document = declared
		? port.documentOf(set.adapterRef)?.readInTransaction(tx, workRef)
		: null;
	if (!declared || !document) return null;
	return {
		...(document.inspection?.bindingRevisionId === set.bindingRevisionId &&
		document.inspection.documentRef === declared.ref &&
		set.agent.collaborationState === "host-bound"
			? { verified: true as const }
			: {}),
		path: declared.path,
		revision: document.revision,
		title: document.title,
		...documentView(document.text, policy.inlineBytes),
		rejected: document.rejected,
		inlineBytes: policy.inlineBytes,
	};
}

/** A host event is reference data, carried separately from the real user input. */
function observedWork(
	work: NonNullable<
		ReturnType<
			NonNullable<DialogueDeps["specialist"]>["workStateInTransaction"]
		>
	>,
	hostEvent: unknown,
) {
	return hostEvent !== null
		? {
				...work,
				current: { work: work.current, hostEvent },
				context: { work: work.context, hostEvent },
			}
		: work;
}

export function prepareSpecialistPrompt(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
	set: SpecialistSet,
	work: Parameters<typeof observedWork>[0],
	report: string,
	language?: GuidanceLanguage,
) {
	const port = deps.specialist!;
	const policy = agentPolicy(set);
	const document = turnDocument(port, set, session.workRef, policy, tx);
	const hostEvent = specialistObservation(deps, tx, run.id, session);
	const notice = guidanceNoticeSchema.safeParse(hostEvent);
	const guidance =
		document && hostEvent === null ? port.guidance?.tool(set) : undefined;
	const candidates =
		guidance && report ? port.guidance?.candidates(tx, language) : undefined;
	const materials =
		set.agent.handoffMaterials && hostEvent === null
			? specialistHandoffMaterials(deps, tx, session.id)
			: [];
	const verified = document?.verified && hostEvent === null;
	const control = specialistControl(
		set,
		[
			...documentTools(set, document?.outlined ?? false, verified),
			...(guidance ? [guidance] : []),
			...(materials.length ? [materialReadTool] : []),
			...specialistReadTools(deps, tx).map(readToolDefinition),
		],
		hostEvent !== null,
		sharedPersona(deps, tx),
		verified,
	);
	const delivery =
		candidates?.length && document
			? {
					workRevision: document.revision,
					candidates,
				}
			: undefined;
	const turn =
		hostEvent === null && !delivery && !set.agent.collaborationState
			? observedTextTurn(deps, tx, run, session)
			: null;
	const privateContext = turn?.observer.promptInTransaction(tx, turn.address);
	const observedReplySchema =
		privateContext &&
		observedSpecialistActionSchema(privateContext.proposalIds);
	const modelControl = delivery
		? structuredSpecialistControl(control, verified)
		: observedReplySchema
			? { ...control, outputSchema: observedReplySchema }
			: control;
	const messages = specialistTurnMessages({
		system: agentSystemMessage(modelControl),
		utterance: hostEvent !== null ? HOST_EVENT_NOTICE : report,
		course: sessionCourse(deps, tx, session, run, policy),
		work: observedWork(work, hostEvent),
		viewing: viewedSpecialistTarget(deps, tx, run),
		nowMs: Date.parse(deps.clock()),
		callsLeft: policy.maxModelCalls,
		...(document ? { document } : {}),
	});
	if (hostEvent === null) {
		const context = specialistHandoffContext(
			deps,
			tx,
			session,
			!!set.agent.conversationHandoff,
			run.id,
		);
		if (context)
			messages.splice(messages.length - 1, 0, {
				role: "user",
				content: "CONVERSATION_HANDOFF=" + JSON.stringify(context),
			});
	}
	if (delivery)
		messages.splice(messages.length - 1, 0, {
			role: "user",
			content: "GUIDANCE_CANDIDATES=" + JSON.stringify(delivery),
		});
	if (privateContext)
		messages.splice(messages.length - 1, 0, {
			role: "user",
			content: "WORK_DATA=" + JSON.stringify(privateContext.data),
		});
	// What the screen the user sent from shows now, as its own domain tells it (the selected part, §4.7).
	const screenFacts =
		hostEvent === null ? sentScreenFactsInTransaction(deps, tx, run) : [];
	if (screenFacts.length)
		messages.splice(messages.length - 1, 0, {
			role: "user",
			content: "SCREEN=" + JSON.stringify(screenFacts.join("\n")),
		});
	if (materials.length)
		messages.splice(messages.length - 1, 0, {
			role: "user",
			content:
				"MATERIAL_REFERENCES=" +
				JSON.stringify(materials.map(({ ref, label }) => ({ ref, label }))),
		});
	return {
		control: modelControl,
		...(verified ? { verifiedRevision: document.revision } : {}),
		messages,
		...(privateContext && observedReplySchema
			? {
					observedTurn: {
						stamp: privateContext.stamp,
						outputSchema: observedReplySchema,
					},
					...(privateContext.messageIds?.length
						? { reads: [{ messageIds: privateContext.messageIds }] }
						: {}),
				}
			: {}),
		...(materials.length ? { materials } : {}),
		...(hostEvent !== null ? { observation: true as const } : {}),
		observedExcerpt: observationExcerpt(hostEvent),
		...(notice.success ? { guidanceNoticeRef: notice.data.requestRef } : {}),
		...(guidance
			? {
					guidanceToolId: guidance.id,
					guidanceReport: report,
					guidanceLanguage: language,
				}
			: {}),
		...(delivery
			? {
					candidateDelivery: {
						acceptedAt: Date.parse(run.createdAt),
						workRevision: delivery.workRevision,
						kind: delivery.candidates.map(({ language }) => language).join(","),
						skillDigest: delivery.candidates
							.map(({ digest }) => digest)
							.join(","),
						requestBytes: Buffer.byteLength(report),
					},
				}
			: {}),
	};
}

/** Prepare a lookup, or resolve a stored notice through the same delivery checks as an explicit lookup. */
export async function appendGuidanceResult(
	deps: DialogueDeps,
	input: TurnInput,
	signal: AbortSignal,
) {
	const port = deps.specialist;
	const guidance = port?.guidance;
	const noticeRef = input.guidanceNoticeRef;
	if (!guidance || (!noticeRef && (!input.guidanceToolId || !guidance.prepare)))
		return;
	const document = port.documentOf(input.adapterRef);
	const currentRevision = (tx: Database) => {
		const run = byId(tx, input.runId);
		const session = sessionById(tx, input.sessionId);
		if (
			run?.status !== "running" ||
			run.revision !== input.revision ||
			turnRefusal(session, input.runId, input.epoch, deps.clock())
		)
			throw Error("guidance_turn_stale");
		return document?.readInTransaction(tx, input.workRef)?.revision;
	};
	const revision = deps.store.read(currentRevision);
	if (revision === undefined) {
		if (noticeRef)
			input.messages.splice(input.messages.length - 1, 0, {
				role: "user",
				content:
					'GUIDANCE_RESULT={"kind":"unavailable","reason":"workspace_unavailable"}',
			});
		return;
	}
	const context = {
		sessionId: input.sessionId,
		sessionEpoch: input.epoch,
		revision,
		signal,
		assertCurrent(tx: Database) {
			if (currentRevision(tx) !== revision)
				throw Error("guidance_revision_changed");
		},
	};
	if (noticeRef) {
		const result = await guidance.read(noticeRef, context);
		signal.throwIfAborted();
		input.messages.splice(input.messages.length - 1, 0, {
			role: "user",
			content: "GUIDANCE_RESULT=" + JSON.stringify(result),
		});
	} else {
		const result = await guidance.prepare?.({
			...context,
			runId: input.runId,
			bindingRevisionId: input.set.bindingRevisionId,
			language: input.guidanceLanguage,
			report: input.guidanceReport,
			deadline: input.deadline,
		});
		signal.throwIfAborted();
		if (result !== undefined)
			input.messages.push(
				toolResultMessage({ tool: input.guidanceToolId, ok: true, result }),
			);
	}
}

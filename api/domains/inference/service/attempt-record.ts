import type { Connection, Resource } from "../../settings";
import { billingPath } from "../../settings/contracts";
import { isAgentConnection } from "../../settings";
import type { CallSession } from "../contracts";
import type { RequestRow } from "../repository";
import type { InferenceMemoryLedger } from "./memory-ledger";

/** A call's resolved session lifetime (LLM calls only). */
export type CallSessionRole = {
	limitIncludesReasoning?: true;
	onGeneration?: CallSession["onGeneration"];
	codexStage?: CallSession["codexStage"];
	codexIntakeRequestId?: CallSession["codexIntakeRequestId"];
	codexFrame?: CallSession["codexFrame"];
	codexLog?: CallSession["codexLog"];
	replyRequired?: true;
	observeInput?: CallSession["observeInput"];
	prepareCodexInput?: CallSession["prepareCodexInput"];
	independent?: CallSession["independent"];
	agentSession?: CallSession["agentSession"];
	sessionRole: "main" | "subagent" | "auxiliary";
	taskId?: string;
	/** An auxiliary call on the conversation's connection, yielding to the conversation. */
	onConversation?: true;
	/** The host's own background work on a connection of its own, yielding to calls made for the user. */
	yields?: true;
	/** A read-ahead on the conversation's connection: its output ends at its bound by design. */
	readAhead?: true;
	/** Main answers, auxiliary controls and parent-bound subagent controls can require strict JSON. */
	outputSchema?: NonNullable<CallSession["outputSchema"]>;
	cloudOutputSchema?: NonNullable<CallSession["cloudOutputSchema"]>;
	/** `main` only: answer on the cloud without trying LARM first. */
	target?: "cloud";
	/** `main` only: a failure of this call leaves the request pending for another call. */
	retainRequest?: true;
	context?: NonNullable<CallSession["context"]>;
	/** `main` only: the marks a reply's feeling is read from (see `CallSession.emotionMarks`). */
	emotionMarks?: readonly string[];
	refs?: { messageIds: string[]; itemIds: string[] };
};

/** The session fields a provider call carries (LARM chooses its connection by them). */
export const sessionCallOptions = (session?: CallSessionRole) =>
	session
		? {
				...(session.independent ? { independent: session.independent } : {}),
				agentSession: session.agentSession,
				sessionRole: session.sessionRole,
				...(session.taskId ? { taskId: session.taskId } : {}),
				...(session.onConversation ? { onConversation: true as const } : {}),
				...(session.yields ? { yields: true as const } : {}),
				...(session.readAhead ? { readAhead: true as const } : {}),
			}
		: {};

/** A bounded list of non-empty marks. */
const validMarks = (marks: readonly unknown[]) =>
	Array.isArray(marks) &&
	marks.length <= 64 &&
	marks.every((m) => typeof m === "string" && m !== "" && m.length <= 16);
const TASK_ID = /^[a-zA-Z0-9_.:-]{1,160}$/;
const REF_LIMIT = 4096;
const refList = (ids: readonly string[] | undefined) => {
	if (
		ids === undefined ||
		ids.length > REF_LIMIT ||
		ids.some((id) => typeof id !== "string" || !id || id.length > 200)
	)
		throw new Error("invalid_session_refs");
	return [...new Set(ids)];
};
const count = (n: unknown) =>
	typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 100_000;

/**
 * The session lifetime of one call, independent of the output mode: a missing role is `auxiliary`, `main` is
 * for answer-mode calls only, `subagent` needs a `taskId` (control mode allowed). Only LLM calls have a role.
 */
export function resolveSession(
	row: RequestRow,
	given?: CallSession,
): CallSessionRole | undefined {
	if (
		given?.failureScope &&
		(row.purpose !== "llm" ||
			given.failureScope !== "call" ||
			(given.sessionRole ?? "auxiliary") !== "auxiliary" ||
			row.mode !== "answer")
	)
		throw new Error("invalid_failure_scope");
	if (row.purpose !== "llm") {
		if (
			given?.independent ||
			given?.agentSession ||
			given?.sessionRole ||
			given?.taskId ||
			given?.context ||
			given?.codexLog ||
			given?.codexStage ||
			given?.codexFrame ||
			given?.replyRequired ||
			given?.prepareCodexInput ||
			given?.refs ||
			given?.outputSchema !== undefined ||
			given?.target !== undefined ||
			given?.retainRequest !== undefined
		)
			throw new Error("invalid_session_role");
		return undefined;
	}
	const sessionRole = given?.sessionRole ?? "auxiliary";
	const controlSchemaAllowed =
		row.mode === "control" &&
		(sessionRole === "auxiliary" ||
			(sessionRole === "subagent" && row.controlPolicyRequestId !== null));
	if (given?.agentSession) {
		const owner = given.agentSession;
		if (
			[owner.agentId, owner.conversationId, owner.branchId].some((id, index) =>
				(index === 1 && id === null) || (index === 2 && id === undefined)
					? false
					: typeof id !== "string" || !id || id.length > 200,
			)
		)
			throw new Error("invalid_session_role");
	}
	if (
		(given?.onConversation && sessionRole !== "auxiliary") ||
		(given?.independent &&
			(sessionRole !== "auxiliary" ||
				row.mode !== "control" ||
				given.onConversation ||
				given.yields)) ||
		(given?.yields && sessionRole !== "auxiliary") ||
		(given?.readAhead && !given.onConversation) ||
		(given?.outputSchema !== undefined &&
			sessionRole !== "main" &&
			!controlSchemaAllowed) ||
		(given?.target !== undefined && sessionRole !== "main") ||
		(given?.retainRequest !== undefined && sessionRole !== "main") ||
		((given?.codexLog ||
			given?.codexStage ||
			given?.codexFrame ||
			given?.replyRequired ||
			given?.prepareCodexInput !== undefined) &&
			sessionRole !== "main") ||
		(given?.emotionMarks !== undefined &&
			(sessionRole !== "main" || !validMarks(given.emotionMarks))) ||
		(sessionRole === "main" && row.mode !== "answer") ||
		(sessionRole === "subagent") !== !!given?.taskId ||
		(given?.taskId !== undefined && !TASK_ID.test(given.taskId))
	)
		throw new Error("invalid_session_role");
	const schema = given?.outputSchema;
	const cloudSchema = given?.cloudOutputSchema;
	if (
		[schema, cloudSchema].some(
			(s) =>
				s !== undefined && (!s || typeof s !== "object" || Array.isArray(s)),
		) ||
		(cloudSchema !== undefined && schema === undefined)
	)
		throw new Error("invalid_output_contract");
	if (given?.target !== undefined && given.target !== "cloud")
		throw new Error("invalid_session_role");
	const context = given?.context;
	if (
		context &&
		(sessionRole !== "main" ||
			!count(context.instructionCount) ||
			!count(context.historyCount) ||
			(context.preserveHistory !== undefined &&
				context.preserveHistory !== true) ||
			(context.protectedCount !== undefined &&
				(!count(context.protectedCount) ||
					context.protectedCount > context.historyCount)))
	)
		throw new Error("invalid_session_context");
	return {
		sessionRole,
		...(given?.codexLog ? { codexLog: given.codexLog } : {}),
		...(given?.replyRequired ? { replyRequired: true as const } : {}),
		...(given?.codexStage ? { codexStage: given.codexStage } : {}),
		...(given?.codexStage === "reply" && given.codexIntakeRequestId
			? { codexIntakeRequestId: given.codexIntakeRequestId }
			: {}),
		...(given?.codexFrame ? { codexFrame: given.codexFrame } : {}),
		...(given?.observeInput ? { observeInput: given.observeInput } : {}),
		...(given?.prepareCodexInput
			? { prepareCodexInput: given.prepareCodexInput }
			: {}),
		...(given?.independent ? { independent: given.independent } : {}),
		...(given?.agentSession ? { agentSession: { ...given.agentSession } } : {}),
		...(given?.taskId ? { taskId: given.taskId } : {}),
		...(given?.onConversation ? { onConversation: true as const } : {}),
		...(given?.yields ? { yields: true as const } : {}),
		...(given?.limitIncludesReasoning
			? { limitIncludesReasoning: true as const }
			: {}),
		...(given?.onGeneration ? { onGeneration: given.onGeneration } : {}),
		...(given?.readAhead ? { readAhead: true as const } : {}),
		...(schema ? { outputSchema: schema } : {}),
		...(cloudSchema ? { cloudOutputSchema: cloudSchema } : {}),
		...(given?.target ? { target: given.target } : {}),
		...(given?.retainRequest ? { retainRequest: true as const } : {}),
		...(context
			? {
					context: {
						instructionCount: context.instructionCount,
						historyCount: context.historyCount,
						...(context.protectedCount
							? { protectedCount: context.protectedCount }
							: {}),
						...(context.preserveHistory
							? { preserveHistory: true as const }
							: {}),
					},
				}
			: {}),
		...(given?.emotionMarks?.length
			? { emotionMarks: [...given.emotionMarks] }
			: {}),
		...(given?.refs
			? {
					refs: {
						messageIds: refList(given.refs.messageIds),
						itemIds: refList(given.refs.itemIds),
					},
				}
			: {}),
	};
}

type Source = "larm" | "cloud";

/** Who bills an attempt: LARM, or the cloud connection's own path. */
function attemptBillingPath(source: Source, connection?: Connection) {
	if (source === "larm") return "larm";
	return connection ? billingPath(connection) : null;
}

/** Records the attempt row in memory when an attempt starts (zero SQLite writes). */
export function recordAttemptStart(
	ledger: InferenceMemoryLedger,
	a: {
		row: RequestRow;
		source: Source;
		selected: { resource: Resource; connection: Connection } | null;
		reason: string | null;
		session?: CallSessionRole;
	},
) {
	const cloud = a.source === "cloud" ? a.selected : null;
	const attemptId = crypto.randomUUID();
	ledger.startAttempt({
		...(a.row.answerAuthority
			? { answerAuthority: a.row.answerAuthority }
			: {}),
		id: attemptId,
		requestId: a.row.id,
		source: a.source,
		connectionId: cloud?.connection.id ?? null,
		connectionName: cloud?.connection.name ?? null,
		connectionKind: cloud?.connection.kind ?? null,
		resourceId: cloud?.resource.id ?? null,
		model: cloud ? cloud.resource.model : (a.row.snapshot.larm.profile ?? null),
		reason: a.reason,
		started: Date.now(),
		sessionRole: a.session?.sessionRole ?? null,
		taskId: a.session?.taskId ?? null,
		billingPath: attemptBillingPath(a.source, a.selected?.connection),
		// Only an agent attempt can be revoked; the references it stood on are what a forget matches.
		refs:
			a.session?.refs && cloud && isAgentConnection(cloud.connection)
				? {
						messageIds: [...a.session.refs.messageIds],
						itemIds: [...a.session.refs.itemIds],
					}
				: null,
	});
	return attemptId;
}

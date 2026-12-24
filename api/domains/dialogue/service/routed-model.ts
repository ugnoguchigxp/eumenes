import { emotionEmojis } from "eumenes-agency";
import {
	type DialogueStep,
	getLogger,
	withLogContext,
} from "../../../infrastructure/logger";
import type { NativeTool } from "../../../infrastructure/chat-stream";
import type { AnswerInference, CallSession, Receipt } from "../../inference";
import type { AgentMessage } from "../contracts";
import type { ChatMessage, DialogueDeps, GenerateInput } from "./context";
import {
	conversationLog,
	logInstructions,
	type LogDecision,
} from "./conversation-log";
import { preparedScreenIsCurrent } from "./run-screen";
import type { RoutedTurnOptions } from "./routed-turn";
import { parseChoice, strictChoiceSchema } from "./routed-choice";
import { callFailed } from "./call-failures";

const log = getLogger("dialogue");

function assertScreenCurrent(
	deps: Pick<DialogueDeps, "screens">,
	input: GenerateInput,
) {
	if (input.screenScope && !preparedScreenIsCurrent(deps, input))
		throw new Error("screen_closed");
}

function callSession(
	input: GenerateInput,
	options: RoutedTurnOptions,
): CallSession {
	return {
		sessionRole: "main",
		agentSession: {
			conversationId: input.conversationId,
			agentId: input.conversationId,
		},
		// The turn settles its request itself (a model answer, or the host's words): a failed call ends only that call,
		// so a choice can be made again, the talk turn follow it, or the host answer.
		retainRequest: true,
		outputLimit: input.harness.call.outputLimit,
		...(options.session?.refs ? { refs: options.session.refs } : {}),
	};
}

export function turnModelCall(
	deps: Pick<
		DialogueDeps,
		"screens" | "conversationAgent" | "jointCodexIntake"
	> & {
		larm: AnswerInference;
	},
	input: GenerateInput,
	options: RoutedTurnOptions,
	onCall: () => void,
	outputHeld: () => boolean,
	onChoice: (receipt: Receipt) => void,
) {
	const { signal } = options;
	const session = callSession(input, options);
	/**
	 * What only the reply call has: where its messages split (a choice call has messages of its own), and that its
	 * feeling is read from its leading emoji when the agent asks for one: the marks are the emojis `runRespond` reads
	 * (the delivery judge is not run for a reply that starts with one).
	 */
	const emotionEnabled = !!deps.conversationAgent.system().emotionRules;
	const replySession = () => ({
		...(options.session?.context ? { context: options.session.context } : {}),
		...(emotionEnabled ? { emotionMarks: emotionEmojis } : {}),
	});

	/** One model call on the run's request: a streamed reply (`onDelta`) or a silent choice (`outputSchema`). */
	const streamed = async (
		messages: ChatMessage[] | AgentMessage[],
		onDelta: ((text: string) => void) | undefined,
		extra: Pick<
			CallSession,
			"outputSchema" | "cloudOutputSchema" | "replyRequired"
		>,
		dialogueStep: DialogueStep,
		tools?: NativeTool[],
		decision?: LogDecision,
		select?: (confirm: () => Promise<void>) => void,
	) => {
		signal.throwIfAborted();
		const stream = deps.larm.executeStream;
		if (!input.requestId || !stream) throw new Error("routed_turn_unavailable");
		const codexLog =
			onDelta && input.codexLog ? conversationLog(input, decision) : undefined;
		if (codexLog && messages[0]?.role === "system")
			messages = [
				{
					...messages[0],
					content: messages[0].content + logInstructions(decision),
				},
				...messages.slice(1),
			] as AgentMessage[];
		const replyOptions = onDelta ? replySession() : undefined;
		// A tool preamble is not an answer. Only the exclusive reply branch can stream before completion.
		if (select && codexLog)
			codexLog.decision = {
				variants: {},
				emotionMarks: replyOptions?.emotionMarks,
				receive() {
					throw Error("invalid_output");
				},
			};
		const fitted =
			onDelta && input.fitHistory
				? await input.fitHistory(
						messages,
						tools,
						signal,
						input.inputRevision,
						codexLog,
					)
				: null;
		signal.throwIfAborted();
		onCall();
		assertScreenCurrent(deps, input);
		let outgoing = (fitted?.messages ?? messages) as ChatMessage[];
		const prepareCodexInput = fitted?.prepareCodexInput;
		if (select && codexLog?.confirm) {
			select(codexLog.confirm);
			delete codexLog.confirm;
		}
		const receipt = await withLogContext(
			{ phase: "generation", dialogueStep },
			() =>
				stream.call(
					deps.larm,
					input.requestId!,
					outgoing,
					signal,
					onDelta,
					onDelta && !outputHeld() ? options.preparation : undefined,
					tools,
					{
						...session,
						...(input.codexLog &&
						!decision &&
						(dialogueStep === "intake" || dialogueStep === "reply")
							? {
									codexStage: dialogueStep,
									...(dialogueStep === "reply" && input.intakeRequestId
										? { codexIntakeRequestId: input.intakeRequestId }
										: {}),
								}
							: {}),
						...(codexLog ? { codexLog } : {}),
						...(input.codexLog && !decision && !select && !deps.jointCodexIntake
							? codexLog
								? { codexFrame: "reply" as const }
								: dialogueStep.startsWith("intake")
									? { codexFrame: "intake" as const }
									: {}
							: {}),
						...replyOptions,
						...(fitted ? { context: fitted.context } : {}),
						...(prepareCodexInput
							? {
									prepareCodexInput: async (threadId, callSignal) => {
										const next = await prepareCodexInput(threadId, callSignal);
										assertScreenCurrent(deps, input);
										if (next) outgoing = next.messages as ChatMessage[];
										return next;
									},
								}
							: {}),
						...extra,
						...(onDelta && input.observeInput
							? { observeInput: input.observeInput }
							: {}),
					},
				),
		);
		return { receipt, messages: outgoing };
	};
	return {
		emotionEnabled,
		streamed,
		/**
		 * A silent choice held to `schema`: the object it returned, null when it is no choice (also a call that ended
		 * with nothing in it), or `cut` when its output ran past the limit (the request turn passes to talk).
		 */
		async choose(
			messages: ChatMessage[],
			schema: Record<string, unknown>,
			silent:
				ReturnType<typeof import("../../inference").silentDecision> | undefined,
			dialogueStep: DialogueStep,
		): Promise<ReturnType<typeof parseChoice> | "cut"> {
			let answered: Receipt;
			try {
				({ receipt: answered } = await streamed(
					messages,
					undefined,
					{
						outputSchema: schema,
						cloudOutputSchema: silent?.format ?? strictChoiceSchema(schema),
					},
					dialogueStep,
				));
			} catch (error) {
				if (signal.aborted || !(error instanceof Error)) throw error;
				if (error.message === "chat_stream_incomplete") return "cut";
				// The choice is the host's aid: a call that failed on its own leaves the turn to the talk turn.
				if (callFailed(error.message)) {
					if (error.message !== "chat_output_empty")
						log.warn("dialogue.choice_failed", { reason: error.message });
					return null;
				}
				throw error;
			}
			signal.throwIfAborted();
			onChoice(answered);
			return parseChoice(
				silent ? JSON.stringify(silent.decode(answered.value)) : answered.value,
			);
		},

		unstreamed(messages: ChatMessage[], signal: AbortSignal) {
			assertScreenCurrent(deps, input);
			return deps.larm.answer(messages, signal);
		},
	};
}

import { systemContext } from "../../../infrastructure/system-context";
import type { CallSession, Messages } from "../../inference/contracts";
import type { GenerateInput } from "./context";
import { INPUT_HEADINGS, dataText, section } from "./input-text";

export interface LogDecision {
	catalog: Record<string, unknown>;
	offeredNotes(notes: unknown): void;
	instructions: string;
	variants: Record<string, Record<string, unknown>>;
	data(history: Messages, extra: Messages, offset: number): unknown;
	receive(value: Record<string, unknown>): void;
	completed(): boolean;
}
export function logInstructions(decision?: LogDecision) {
	return (
		"\n\n" +
		systemContext("dialogue.contexts.system.conversation-log", {}) +
		(decision ? "\n\n" + decision.instructions : "")
	);
}

/** The stored log and this turn use the same role/text framing. Current indices never renumber old rows. */
export function conversationLog(
	input: Pick<GenerateInput, "utterances" | "codexLog">,
	decision?: LogDecision,
): NonNullable<CallSession["codexLog"]> {
	const words = input.utterances.map(dataText);
	const suffix = section(INPUT_HEADINGS.user, words);
	return {
		...(decision
			? { decision: { variants: decision.variants, receive: decision.receive } }
			: {}),
		render(messages) {
			if (!suffix) throw new Error("invalid_session_context");
			const pos = messages.findIndex(
				(m) =>
					m.role === "user" &&
					(m.content === suffix || m.content.endsWith("\n\n" + suffix)),
			);
			if (pos < 0) throw new Error("invalid_session_context");
			const state = messages[pos]!.content.slice(0, -suffix.length).trimEnd();
			const past = messages.slice(0, pos).filter((m) => m.role !== "system");
			const opening = past[0]?.content;
			const framed =
				opening?.startsWith(INPUT_HEADINGS.memory + "\n") ||
				opening?.startsWith(INPUT_HEADINGS.summary + "\n");
			const [memory, summary] = framed ? opening!.split(/^## Summary\n/mu) : [];
			const history = framed ? past.slice(1) : past;
			const log = [
				...(summary ? [{ kind: "summary", content: summary }] : []),
				...history.map(({ role, content }) => ({ role, content })),
			];
			const current = words.map((content) => {
				const index = log.length;
				log.push({ role: "user", content });
				return index;
			});
			const extra = messages.slice(pos + 1);
			let image = 1;
			const imageReferences = messages.flatMap<{
				log?: number;
				continuation?: number;
				images: number[];
			}>((m, i) => {
				if (!m.images?.length) return [];
				const indexes = m.images.map(() => image++);
				if (i > pos) return [{ continuation: i - pos - 1, images: indexes }];
				const index =
					i === pos
						? current[
								input.codexLog?.current.indexOf(
									input.codexLog.imageSource ?? "",
								) ?? -1
							]
						: i - pos + history.length + (summary ? 1 : 0);
				if (index === undefined || index < 0)
					throw new Error("invalid_session_context");
				return [{ log: index, images: indexes }];
			});
			return JSON.stringify({
				...decision?.catalog,
				...(memory ? { memory: memory.trimEnd() } : {}),
				log,
				current,
				state,
				...(imageReferences.length ? { imageReferences } : {}),
				...(decision
					? { intake: decision.data(history, extra, summary ? 1 : 0) }
					: {}),
				...(extra.length
					? {
							continuation: extra.map(
								({ role, content, tool_calls, tool_call_id }) => ({
									role,
									content,
									tool_calls,
									tool_call_id,
								}),
							),
						}
					: {}),
			});
		},
	};
}

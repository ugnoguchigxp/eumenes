import type { LarmPort } from "../../domains/larm";
import { drawingFixture } from "../../domains/excalidraw/test/connection.fixture";
import {
	afterUtterance,
	toolResults,
} from "../toolchain/conversation-script.fixture";
import { answerUtterance, handOver } from "./conversation-turn.fixture";
export function excalidrawFixture(action: "create" | "library" = "create") {
	const external = drawingFixture(),
		stages: string[] = [],
		contexts: string[] = [];
	const delegate = handOver("excalidraw.edit", "準備します。");
	const model: LarmPort = {
		status: () => ({ state: "ready", capabilities: ["llm"] }),
		connect: async () => {},
		close: async () => {},
		transcribe: async () => "",
		speak: async () => new Uint8Array(),
		answer: async (messages, _signal, options) => {
			contexts.push(JSON.stringify(messages));
			const turn = answerUtterance(
				options,
				messages,
				options?.onToolCalls,
				(loop) => {
					const [receipt] = toolResults(afterUtterance(loop), "delegate");
					if (
						receipt?.startsWith("{") &&
						JSON.parse(receipt).delegated === true
					)
						return { text: "図の作成を受け付けました。" };
					return delegate(loop);
				},
				() => stages.push("route"),
			);
			if (turn !== undefined) return turn;
			if (messages[0]?.content.includes("OUTPUT_SCHEMA=")) {
				stages.push("plan");
				return JSON.stringify({
					action,
					referenceId: null,
					revision: null,
					title: "構成図",
				});
			}
			throw new Error("fixture_unexpected_model_call");
		},
	};
	return { ...external, model, stages, contexts };
}

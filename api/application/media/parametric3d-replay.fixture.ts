import { harness } from "../toolchain/toolchain.fixture";
import type { FormaInspect } from "../../domains/parametric3d";

const artifactRevisionId = "artifact:parametric3d.workspace@2";
type Work = {
	revision: number;
	workRef: string;
	savedRef: string | null;
	dirty: boolean;
	script: string;
	inspect: FormaInspect | null;
};
export async function replay3d(steps: unknown[]) {
	const prompts: string[][] = [];
	const h = await harness({
		parametric3d: true,
		specialist: (messages) => {
			prompts.push(messages.map((m) => m.content));
			const step = steps.shift();
			return typeof step === "function" ? step(prompts.at(-1)!) : step;
		},
	});
	const sessionId = crypto.randomUUID();
	let sequence = 0;
	async function work() {
		const params = encodeURIComponent(
			JSON.stringify({ conversationId: "main" }),
		);
		const response = await h.request(
			`/api/toolchain-artifacts/${artifactRevisionId}/sources/parametric3d-studio?params=${params}`,
		);
		if (!response.ok) throw new Error("studio_unavailable_" + response.status);
		return ((await response.json()) as { data: { work: Work } }).data.work;
	}
	async function ask(text: string) {
		const start = performance.now();
		const response = await h.request("/api/runs", {
			requestId: crypto.randomUUID(),
			conversationId: "main",
			text,
			addressee: { screen: artifactRevisionId },
			viewing: {
				screen: {
					artifactRevisionId,
					sessionId,
					sequence: ++sequence,
					observedAt: new Date().toISOString(),
					phase: "ready",
				},
			},
		});
		if (response.status !== 202)
			throw new Error("run_rejected_" + response.status);
		const { id } = (await response.json()) as { id: string };
		const run = await h.dialogue.waitForTerminal(id, { timeoutMs: 30000 });
		if (!run) throw new Error("run_timeout");
		return {
			run,
			elapsedMs: performance.now() - start,
			answer: run.answerMessageId
				? h.conversation.message(run.answerMessageId)?.text
				: null,
			work: await work(),
		};
	}
	return { h, ask, prompts, work };
}

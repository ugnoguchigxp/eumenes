import {
	installCandidate,
	jointSteps,
} from "../api/application/media/parametric3d-candidate.fixture";
import type { LarmPort } from "../api/domains/larm";
import { harness } from "../api/application/toolchain/toolchain.fixture";
import { isUtteranceRound } from "../api/application/toolchain/conversation-script.fixture";

/**
 * Browser-test backend for tests/browser/parametric3d-screen.spec.ts: the real toolchain harness with the
 * parametric 3D studio (a screen-bound session toolchain on the real Forma CLI) and one scripted model.
 * - The specialist (a call with `TOOLS=`) answers by the request of its turn: `requests.create` writes a
 *   cylinder stand with `doc.write` and replies with the turn; `requests.weekday` is not about the work and is
 *   passed to the conversation agent; anything else is answered "承知しました。".
 * - The conversation agent answers every utterance itself: `requests.weekday` with "水曜日です。", anything else
 *   with "かしこまりました。" (it never hands over: the screen opens the session).
 */
const requests = {
	create: "台座を作ってください",
	weekday: "今日は何曜日ですか",
};
const STAND = 'units("mm")\nresult = cyl(40, 5, segs=64, z0=0)';

type Prompt = Parameters<LarmPort["answer"]>[0];

/** The specialist's request (the last user message that is not a tool result) and its document state. */
function specialistTurn(messages: Prompt) {
	const text = messages.map((m) => m.content).join("\n");
	const request =
		messages
			.filter((m) => m.role === "user" && !m.content.startsWith("TOOL_RESULT="))
			.at(-1)?.content ?? "";
	const revision = Number(
		/CURRENT_DOCUMENT path=model\.forma revision=(\d+)/.exec(text)?.[1] ?? 0,
	);
	const base = /STATE_UPDATE_BASE=(\{.*\})/.exec(text)?.[1];
	return {
		request,
		revision,
		// A stateful session's output carries its state update (none here: the base as it is).
		stateUpdate: base ? (JSON.parse(base) as unknown) : undefined,
		applied: messages.at(-1)?.content.startsWith("TOOL_RESULT=") === true,
	};
}

// Only this isolated fixture can load the verification bundle. No runtime switch.
const scenario = process.argv[2];
const verification =
	scenario === "joint" || scenario === "gap"
		? jointSteps(scenario === "gap")
		: null;
const model: LarmPort = {
	status: () => ({ state: "ready", capabilities: ["llm", "asr", "tts"] }),
	connect: async () => {},
	close: async () => {},
	transcribe: async () => "",
	speak: async () => new Uint8Array(48),
	answer: async (messages, _signal, options) => {
		const system = messages[0]!.content;
		if (system.includes("転記された発話の主要な言語"))
			return JSON.stringify({
				status: "identified",
				languages: ["ja"],
				confidence: 0.99,
			});
		if (system.includes("TOOLS=")) {
			if (verification) {
				const step = verification.shift();
				if (!step) throw new Error("unexpected_specialist_step");
				return JSON.stringify(step(messages.map((m) => m.content)));
			}
			const { request, revision, stateUpdate, applied } =
				specialistTurn(messages);
			const state = stateUpdate ? { stateUpdate } : {};
			if (request.includes(requests.weekday))
				return JSON.stringify({ action: "pass", ...state });
			if (request.includes(requests.create) && !applied)
				return JSON.stringify({
					action: "invoke",
					tool: "doc.write",
					arguments: {
						baseRevision: revision,
						title: "スマホ台座",
						content: STAND,
					},
					text: "台座を作りました。",
					...state,
				});
			return JSON.stringify({
				action: "reply",
				text: request.includes(requests.create)
					? "台座を作りました。"
					: "承知しました。",
				...state,
			});
		}
		if (isUtteranceRound(options)) {
			const question = messages
				.filter((m) => m.role === "user")
				.at(-1)!.content;
			return question.includes(requests.weekday)
				? "水曜日です。"
				: "かしこまりました。";
		}
		return "かしこまりました。";
	},
};

const h = await harness({ parametric3d: true, model });
if (verification) await installCandidate(h);
const settings = h.settings.get();
await h.settings.apply({
	requestId: crypto.randomUUID(),
	expectedRevision: settings.revision,
	settings: {
		...settings,
		general: { ...settings.general, agentName: "ルリ" },
		voice: { ...settings.voice, autoSpeak: false },
	},
	keys: [],
});
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.EUMENES_PORT),
	fetch: h.app.fetch,
});
const stop = async () => {
	await h.close();
	server.stop(true);
	process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

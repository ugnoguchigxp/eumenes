import { afterEach, expect, test } from "bun:test";
import type { LarmPort } from "../../domains/larm";
import { collaborationScript } from "./collaboration-script.fixture";
import {
	searchThenDelegate,
	conversationByScript,
	utteranceOf,
} from "./conversation-script.fixture";
import { waitFor } from "../../infrastructure/wait-for";
import { harness } from "./toolchain.fixture";

/**
 * Spoken requests to the UI studio's specialist: the first switches the conversation to the specialist
 * in the same run, a later one is addressed to it directly. Each reply must be spoken; the run's answer
 * request is accepted as the host's (the specialist, not the conversation's model, answered), else the
 * voice turn ended `permission_revoked`. Nothing but the models is faked.
 */
const requests = {
	create: "来場者アンケートのUIを作ってください",
	soften: "もっとやわらかい雰囲気にしてください",
	broken: "いい感じに直してください",
};
const replies = {
	[requests.create]: "アンケートの初稿を作りました。",
	[requests.soften]: "雰囲気をやわらかくしました。",
} as Record<string, string>;
const definition = (title: string) => ({
	view: "layout",
	direction: "stack",
	children: [{ view: "text-block", title }],
});
const wav = () => {
	const bytes = new Uint8Array(48);
	bytes.set(new TextEncoder().encode("RIFF"));
	bytes.set(new TextEncoder().encode("WAVE"), 8);
	return bytes;
};

/** The utterance the next voice turn transcribes to. */
let spoken = requests.create;
const preamble = "構成を確認しました。";
const announcement = "制作担当に引き継ぎます。";
function model(synthesized: string[]): LarmPort {
	const port: LarmPort = {
		status: () => ({ state: "ready", capabilities: ["llm", "asr", "tts"] }),
		connect: async () => {},
		close: async () => {},
		transcribe: async () => spoken,
		speak: async (text) => {
			synthesized.push(text);
			return wav();
		},
		answer: async (messages, _signal, options) => {
			const system = messages[0]!.content;
			if (system.includes("転記された発話の主要な言語"))
				return JSON.stringify({
					status: "identified",
					languages: ["ja"],
					confidence: 0.99,
				});
			// The specialist writes the work document with the reply it speaks once that succeeds: one call.
			if (system.includes("TOOLS=")) {
				// Prose twice: the turn ends with the host's failure notice.
				if (spoken === requests.broken) return "これはJSONではありません";
				const revision = Number(
					/CURRENT_DOCUMENT path=definition\.json revision=(\d+)/.exec(
						messages.map((m) => m.content).join("\n"),
					)?.[1] ?? 0,
				);
				return collaborationScript(
					{
						action: "invoke",
						tool: "doc.write",
						arguments: {
							baseRevision: revision,
							title: spoken,
							content: definition(spoken),
						},
						text: replies[spoken],
					},
					messages,
				);
			}
			// The conversation finds the studio and hands it the request.
			const conversation = conversationByScript(options, messages, (loop) => {
				const step = searchThenDelegate(
					(candidate) => candidate.id === "ui.compose",
					utteranceOf(loop),
					{ announcement, impact: "create" },
				)(loop);
				return step.calls?.[0]?.name === "delegate"
					? { ...step, text: preamble }
					: step;
			});
			return conversation ?? "かしこまりました。";
		},
	};
	port.answerStream = async (messages, signal, onDelta, options) => {
		const text = await port.answer(messages, signal, options);
		if (text) onDelta(text);
		return text;
	};
	return port;
}

/** The host's words for a specialist turn that failed (dialogue's fixed failure notice). */
const FAILED_REPLY =
	"うまく進められませんでした。作業は変えていません。もう一度言ってもらえますか。";

const rigs: Array<{ close: () => Promise<void> }> = [];
afterEach(async () => {
	for (const rig of rigs.splice(0)) await rig.close();
});

/** Speaks `text`, plays every chunk as it arrives, and returns the voice turn and its run once both end. */
async function speak(
	h: Awaited<ReturnType<typeof harness>>,
	sessionId: string,
	sequence: number,
	text: string,
) {
	spoken = text;
	const id = crypto.randomUUID();
	await h.voice.accept(sessionId, 1, sequence, id, wav());
	await waitFor(() => h.voice.get(id)?.status === "input_ready");
	await h.voice.commit(id, h.voice.get(id)!.revision);
	const played = new Set<number>();
	const generations = new Set<number>();
	for (let tick = 0; tick < 100; tick++) {
		const turn = h.voice.get(id)!;
		for (const chunk of turn.audioChunks ?? [])
			if (!played.has(chunk.index)) {
				played.add(chunk.index);
				generations.add(turn.audioGeneration!);
				const ack = await h.request(
					`/api/voice/turns/${id}/played?index=${chunk.index}`,
					{ audible: true },
				);
				expect(ack.status).toBe(200);
			}
		const run = turn.runId ? h.dialogue.get(turn.runId) : null;
		if (
			["failed", "ready", "played", "completed"].includes(turn.status) &&
			run &&
			!["queued", "running"].includes(run.status)
		)
			break;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	const turn = h.voice.get(id)!;
	return {
		turn,
		run: h.dialogue.get(turn.runId!)!,
		generations: [...generations],
	};
}

test("a spoken request switches to the specialist; its reply is spoken, and so is the reply to the next spoken request", async () => {
	const synthesized: string[] = [];
	const h = await harness({ uiCompositions: true, model: model(synthesized) });
	rigs.push(h);
	const sessionId = crypto.randomUUID();
	h.voice.start(sessionId, 1);

	const first = await speak(h, sessionId, 1, requests.create);
	expect(first.run.status).toBe("completed");
	expect({
		status: first.turn.status,
		error: first.turn.error ?? null,
	}).not.toMatchObject({
		status: "failed",
	});
	expect(first.turn.error ?? null).toBeNull();
	expect(first.turn.status).not.toBe("failed");
	expect(h.dialogue.answerText(first.run.id)).toBe(replies[requests.create]!);
	expect(first.run.announcement).toBeTruthy();
	expect(synthesized).toEqual([
		preamble,
		first.run.announcement!,
		replies[requests.create]!,
	]);
	expect(first.generations).toEqual([0, 1]);

	// The specialist is now the addressee: the next request never reaches the conversation's model.
	const second = await speak(h, sessionId, 2, requests.soften);
	expect(second.run.status).toBe("completed");
	expect(second.turn.error ?? null).toBeNull();
	expect(second.turn.status).not.toBe("failed");
	expect(h.dialogue.answerText(second.run.id)).toBe(replies[requests.soften]!);
}, 20000);

test("speech delivery failure stays available on the completed run's diagnostic report", async () => {
	const h = await harness({
		voiceText: "配信の確認をお願いします。",
		firstRound: () => ({ text: "音声の配信を確認します。" }),
		speechFailure: true,
	});
	rigs.push(h);
	const sessionId = crypto.randomUUID(),
		id = crypto.randomUUID();
	h.voice.start(sessionId, 1);
	await h.voice.accept(sessionId, 1, 1, id, wav());
	await waitFor(() => h.voice.get(id)?.status === "input_ready");
	await h.voice.commit(id, h.voice.get(id)!.revision);
	await waitFor(() => h.voice.get(id)?.status === "failed");
	const runId = h.voice.get(id)!.runId!;
	expect(h.dialogue.get(runId)?.status).toBe("completed");
	const report = await h.request(`/api/runs/${runId}/error-report`);
	expect(report.status).toBe(200);
	const { text } = await report.json();
	expect(text).toContain(`utteranceId ${id}`);
	expect(text).toMatch(/- e\d+ 音声の配信 \/ fixture_tts_failed/u);
});

test("a spoken request whose specialist turn fails is answered and spoken with the host's failure notice", async () => {
	const synthesized: string[] = [];
	const h = await harness({ uiCompositions: true, model: model(synthesized) });
	rigs.push(h);
	const sessionId = crypto.randomUUID();
	h.voice.start(sessionId, 1);
	await speak(h, sessionId, 1, requests.create);
	const failed = await speak(h, sessionId, 2, requests.broken);
	expect(failed.run).toMatchObject({
		status: "completed",
		error: "specialist_invalid_contract",
	});
	expect(failed.turn.error ?? null).toBeNull();
	expect(failed.turn.status).not.toBe("failed");
	expect(h.dialogue.answerText(failed.run.id)).toBe(FAILED_REPLY);
	// Spoken sentence by sentence, all of it.
	expect(synthesized.slice(-3).join("")).toBe(FAILED_REPLY);
	// The specialist still listens: saying it again reaches it.
	const again = await speak(h, sessionId, 3, requests.soften);
	expect(again.run).toMatchObject({ status: "completed", error: null });
	expect(h.dialogue.answerText(again.run.id)).toBe(replies[requests.soften]!);
}, 20000);

import { afterEach, expect, test } from "bun:test";
import { configureLogging } from "../../../infrastructure/logger";
import type { CollaborationState } from "../contracts/collaboration-state";
import { NO_AGENT, setup, type Harness } from "./specialist.fixture";

/**
 * A question is its own action and the host checks its fields (spec specialist-over-asking-improvement 2026-12-09
 * §6.1); a valid operation is not lost to a broken state update (§6.3).
 */
const open: Harness[] = [];
afterEach(async () => {
	configureLogging({ level: "silent" });
	for (const h of open.splice(0)) await h.close();
});
async function harness(options: Parameters<typeof setup>[0] = {}) {
	const h = await setup(options);
	open.push(h);
	return h;
}
const reply = (text: string) => ({ action: "reply", text });
const ask = (reason: string, assumed: string | null, text: string) => ({
	action: "ask",
	reason,
	assumed,
	text,
});
const invoke = (title: string, text?: string) => ({
	action: "invoke",
	tool: "draft.apply",
	arguments: { title },
	...(text ? { text } : {}),
});
async function start(h: Harness) {
	h.handOver({ request: "作って" });
	h.state.specialist.push(reply("はじめます"));
	await h.ask("作って");
}
const lastPrompt = (h: Harness) =>
	h.state.specialistPrompts
		.at(-1)!
		.map((m) => m.content)
		.join("\n");
const answer = (h: Harness, run: { answerMessageId: string | null }) =>
	h.conversation.message(run.answerMessageId!)!.text;
function capture() {
	const lines: Array<Record<string, unknown>> = [];
	configureLogging({
		level: "info",
		destination: { write: (line) => void lines.push(JSON.parse(line)) },
	});
	return (event: string) => lines.filter((line) => line.event === event);
}

test("a value the specialist could set itself is not asked: the host sends the question back and the work is done", async () => {
	const h = await harness();
	await start(h);
	const logged = capture();
	h.state.specialist.push(
		ask("value", "溝の幅12mm・深さ8mm", "溝の幅と深さはどうしますか。"),
		invoke("台座", "溝の幅12mm・深さ8mmで作りました。"),
	);
	const run = await h.ask("台座を作って");
	expect(run.status).toBe("completed");
	expect(answer(h, run)).toBe("溝の幅12mm・深さ8mmで作りました。");
	expect(lastPrompt(h)).toContain(
		'TOOL_RESULT={"ok":false,"error":"ask_has_assumed"',
	);
	expect(h.state.invocations).toHaveLength(1);
	expect(logged("dialogue.specialist_ask_returned")).toMatchObject([
		{ reason: "ask_has_assumed" },
	]);
	// The question never reached the user, so the next utterance is no answer.
	h.state.specialist.push(ask("value", null, "角度は何度にしますか。"));
	const next = await h.ask("背もたれを寝かせて");
	expect(answer(h, next)).toBe("角度は何度にしますか。");
	expect(logged("dialogue.specialist_ask_returned")).toHaveLength(1);
});

test("a question only the user can settle goes to the user; right after it, another value question without work is sent back once", async () => {
	const h = await harness();
	await start(h);
	h.state.specialist.push(ask("target", null, "どの台座ですか。"));
	const asked = await h.ask("縁を丸めて");
	expect(answer(h, asked)).toBe("どの台座ですか。");
	expect(h.state.invocations).toHaveLength(0);

	// The previous turn asked and nothing was done since: this utterance is the answer.
	h.state.specialist.push(
		ask("value", null, "丸める量は何mmですか。"),
		ask("value", null, "丸める量は何mmですか。"),
	);
	const again = await h.ask("さっきの台座");
	expect(lastPrompt(h)).toContain('"error":"ask_without_progress"');
	// Sent back once per turn: the second question goes to the user.
	expect(answer(h, again)).toBe("丸める量は何mmですか。");

	// Work done in the turn is progress: a question after it goes to the user at once.
	h.state.specialist.push(
		invoke("台座"),
		ask("value", null, "穴の数はいくつですか。"),
	);
	const after = await h.ask("2mmで");
	expect(answer(h, after)).toBe("穴の数はいくつですか。");
	expect(lastPrompt(h)).not.toContain("ask_without_progress");

	// Consent is never decided by the specialist: it goes to the user even right after a question.
	h.state.specialist.push(ask("consent", null, "未保存の変更を捨てますか。"));
	const consent = await h.ask("前の版に戻して");
	expect(answer(h, consent)).toBe("未保存の変更を捨てますか。");
	expect(lastPrompt(h)).not.toContain('"error":"ask_');
});

test("the contract: an ask names its reason, and no other action carries a reason or an assumed value", async () => {
	const h = await harness();
	await start(h);
	h.state.specialist.push(
		{ action: "ask", text: "どれですか。" },
		{ ...reply("作りました。"), reason: "value" },
	);
	const run = await h.ask("作って");
	expect(run).toMatchObject({
		status: "completed",
		error: "specialist_invalid_contract",
	});
});

test("a valid operation runs when only its state update is wrong; the state stays, and a reply still goes to the repair", async () => {
	const h = await harness({
		agent: { ...NO_AGENT, collaborationState: true },
	});
	let broken = false;
	const original = h.larm.executeControl!;
	h.larm.executeControl = async (...args) => {
		const receipt = await original(...args);
		const text = args[1].map((m) => m.content).join("\n");
		const read = (name: string) =>
			JSON.parse(
				text
					.split("\n")
					.find((line) => line.startsWith(name + "="))!
					.slice(name.length + 1),
			);
		const state = read("COLLABORATION_STATE") as CollaborationState;
		const { host } = read("SOURCE_REGISTRY");
		const ref = host.sources.at(-1)!.ref as string;
		return {
			...receipt,
			value: JSON.stringify({
				...JSON.parse(String(receipt.value)),
				stateUpdate: {
					coreContractVersion: 1,
					sessionId: state.sessionId,
					epoch: host.epoch,
					expectedRevision: state.revision,
					sourceRevision: host.sourceRevision,
					work: host.work,
					// The answered question is replaced by an id the state no longer holds.
					upserts: !broken
						? []
						: [
								{
									id: "groove",
									kind: "condition",
									status: "confirmed",
									value: "12mm",
									sourceRefs: [ref],
									supersedes: ["groove-question"],
								},
							],
					removals: [],
				},
			}),
		};
	};
	await start(h);
	const session = (await h.session())!;
	const before = h.dialogue.specialistCollaborationState(session.id);
	broken = true;
	const logged = capture();
	h.state.specialist.push(invoke("台座", "作りました。"));
	const run = await h.ask("はい、その寸法で作って");
	expect(run.status).toBe("completed");
	expect(answer(h, run)).toBe("作りました。");
	expect(h.state.invocations).toHaveLength(1);
	expect(h.dialogue.specialistCollaborationState(session.id)).toEqual(before);
	expect(logged("dialogue.specialist_state_skipped")).toMatchObject([
		{ reason: "superseded_fact_missing" },
	]);

	h.state.specialist.push(reply("作りました。"), reply("作りました。"));
	const replied = await h.ask("確認して");
	expect(replied).toMatchObject({
		status: "completed",
		error: "specialist_invalid_contract",
	});
});

test("an output with a closing bracket too many is read with it taken out, and the work is done", async () => {
	const h = await harness();
	await start(h);
	const logged = capture();
	h.state.specialist.push(
		'{"action":"invoke","tool":"draft.apply","arguments":{"title":"台座"},"text":"作りました。"}}',
	);
	const run = await h.ask("台座を作って");
	expect(run.status).toBe("completed");
	expect(answer(h, run)).toBe("作りました。");
	expect(h.state.invocations).toHaveLength(1);
	expect(logged("dialogue.specialist_output_completed")).toMatchObject([
		{ count: 1 },
	]);
	expect(logged("dialogue.specialist_output_rejected")).toHaveLength(0);
});

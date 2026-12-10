import { afterEach, expect, test } from "bun:test";
import { configureLogging } from "../../../infrastructure/logger";
import { setup, type Harness } from "./specialist.fixture";

/**
 * Outputs the decoder cannot read (spec specialist-remaining-issues 2026-12-10 §3.2–§3.4): the rejection logs its
 * form, prose and empty outputs get their own correction sentence, an empty output goes to the one repair, and
 * closing tags behind a complete object are taken out by the host.
 */
const open: Harness[] = [];
afterEach(async () => {
	configureLogging({ level: "silent" });
	for (const h of open.splice(0)) await h.close();
});
async function started() {
	const h = await setup();
	open.push(h);
	h.handOver({ request: "作って" });
	h.state.specialist.push({ action: "reply", text: "はじめます" });
	await h.ask("作って");
	return h;
}
const invoke = (text: string) => ({
	action: "invoke",
	tool: "draft.apply",
	arguments: { title: "台座" },
	text,
});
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
const emptyOutput = () => {
	throw new Error("cloud_agent_empty_output");
};
const NOT_OBJECT = "直前の出力はJSONオブジェクトではなく文でした。";
const EMPTY = "直前の出力は空でした。";

test("a prose question is corrected as prose and, sent again as an ask, reaches the user", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push("背もたれの角度は何度にしますか？", {
		action: "ask",
		reason: "target",
		assumed: null,
		text: "どちらの背もたれですか。",
	});
	const run = await h.ask("背もたれを寝かせて");
	expect(run.status).toBe("completed");
	expect(answer(h, run)).toBe("どちらの背もたれですか。");
	expect(lastPrompt(h)).toContain(NOT_OBJECT);
	expect(logged("dialogue.specialist_output_rejected")).toMatchObject([
		{ shape: "not_object", repairAttempt: 0 },
	]);
});

test("a broken object is corrected without the prose sentence", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push('{"action":"reply","text":"はい"', {
		action: "reply",
		text: "はい。",
	});
	const run = await h.ask("縁を丸めて");
	expect(run.status).toBe("completed");
	expect(lastPrompt(h)).not.toContain(NOT_OBJECT);
	expect(logged("dialogue.specialist_output_rejected")).toMatchObject([
		{ shape: "syntax" },
	]);
});

test("an empty output goes to the repair and the work is done in the same turn", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push(emptyOutput, invoke("台座を作りました。"));
	const run = await h.ask("台座を作って");
	expect(run.status).toBe("completed");
	expect(answer(h, run)).toBe("台座を作りました。");
	expect(h.state.invocations).toHaveLength(1);
	expect(lastPrompt(h)).toContain(EMPTY);
	expect(logged("dialogue.specialist_output_rejected")).toMatchObject([
		{ shape: "empty", violations: expect.stringContaining("empty_output") },
	]);
});

test("two empty outputs in a row end as an invalid contract; another provider failure is not repaired", async () => {
	const h = await started();
	h.state.specialist.push(emptyOutput, emptyOutput);
	const empty = await h.ask("台座を作って");
	// The host's failure notice is the reply (spec specialist-silent-failure-notice 2026-12-10).
	expect(empty.status).toBe("completed");
	expect(empty.error).toBe("specialist_invalid_contract");
	const calls = h.state.specialistPrompts.length;
	h.state.specialist.push(() => {
		throw new Error("provider_unavailable");
	});
	const other = await h.ask("台座を作って");
	expect(other.status).toBe("failed");
	expect(h.state.specialistPrompts.length).toBe(calls + 1);
});

test("a closing tag behind a complete object is taken out by the host", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push(
		`${JSON.stringify(invoke("作りました。"))}\n</final>`,
	);
	const run = await h.ask("台座を作って");
	expect(run.status).toBe("completed");
	expect(answer(h, run)).toBe("作りました。");
	expect(h.state.specialistPrompts).toHaveLength(2);
	expect(logged("dialogue.specialist_output_completed")).toMatchObject([
		{ kind: "close_tag", count: 1 },
	]);
	expect(logged("dialogue.specialist_output_rejected")).toHaveLength(0);
});

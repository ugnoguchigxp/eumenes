import { afterEach, expect, test } from "bun:test";
import { configureLogging } from "../../../infrastructure/logger";
import { waitFor } from "../../../infrastructure/wait-for";
import { FAILED_REPLY } from "../service/specialist-failure";
import { setup, type Harness } from "./specialist.fixture";

/**
 * A specialist's turn that ends without a reply (spec specialist-silent-failure-notice 2026-12-10): the host's fixed
 * words become the reply of a completed run that keeps the failure's code, are kept out of memory, and the session
 * stays the user's addressee.
 */
const open: Harness[] = [];
afterEach(async () => {
	configureLogging({ level: "silent" });
	for (const h of open.splice(0)) await h.close();
});
async function started(options: Parameters<typeof setup>[0] = {}) {
	const h = await setup(options);
	open.push(h);
	h.handOver({ request: "作って" });
	h.state.specialist.push(reply("はじめます"));
	await h.ask("作って");
	return h;
}
const reply = (text: string) => ({ action: "reply", text });
const readHistory = { action: "invoke", tool: "read_history", arguments: {} };
const providerFailure = (code: string) => () => {
	throw new Error(code);
};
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

test("two rejected outputs: the host's words are the reply, the code stays on the completed run, and the session goes on", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push({ action: "reply" }, { action: "reply" });
	const failed = await h.ask("背もたれを寝かせて");
	expect(failed).toMatchObject({
		status: "completed",
		error: "specialist_invalid_contract",
	});
	expect(answer(h, failed)).toBe(FAILED_REPLY);
	expect(h.work()[0]!.holder).toBeNull();
	expect((await h.session())!.state).toBe("active");
	const warned = logged("dialogue.specialist_turn_failed");
	expect(warned).toMatchObject([
		{
			runId: failed.id,
			reason: "specialist_invalid_contract",
			toolchainId: "fake.studio",
			status: "notice",
		},
	]);
	expect(JSON.stringify(warned)).not.toContain(FAILED_REPLY);
	// Kept in the history as the specialist's words, not learned from.
	const said = h
		.log()
		.filter((e) => e.type === "said" && e.by === "specialist")
		.map((e) => h.fields(e));
	expect(said.at(-1)).toMatchObject({
		text: FAILED_REPLY,
		memory: "history_only",
	});
	// Saying it again reaches the same specialist.
	h.state.specialist.push(reply("寝かせました"));
	const again = await h.ask("背もたれを寝かせて");
	expect(again).toMatchObject({ status: "completed", error: null });
	expect(answer(h, again)).toBe("寝かせました");
});

test("calls used up with no operation done, and a provider's failure, are told the same way", async () => {
	const h = await started();
	h.state.specialist.push(readHistory, readHistory, readHistory, readHistory);
	const limit = await h.ask("前に何を話した？");
	expect(limit).toMatchObject({
		status: "completed",
		error: "specialist_turn_limit",
	});
	expect(answer(h, limit)).toBe(FAILED_REPLY);
	h.state.specialist.push(providerFailure("cloud_agent_output_limit"));
	const provider = await h.ask("台座を作って");
	expect(provider).toMatchObject({
		status: "completed",
		error: "cloud_agent_output_limit",
	});
	expect(answer(h, provider)).toBe(FAILED_REPLY);
});

test("an operation that succeeded before the failure is reported as the work updated", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push(
		{ action: "invoke", tool: "draft.apply", arguments: { title: "台座" } },
		providerFailure("cloud_agent_output_limit"),
	);
	const run = await h.ask("台座を作って");
	expect(run).toMatchObject({
		status: "completed",
		error: "cloud_agent_output_limit",
	});
	expect(answer(h, run)).toBe("台座を更新しました。");
	expect(h.state.invocations).toHaveLength(1);
	expect(logged("dialogue.specialist_turn_failed")).toMatchObject([
		{ reason: "cloud_agent_output_limit", status: "updated" },
	]);
});

// A turn needs more than five seconds left to start, so this one waits a little over that.
test("a turn out of time is told as a failure too", async () => {
	const h = await started({
		limits: { runMs: 1_200_000, turnMs: 5_200, inferenceMs: 600_000 },
	});
	h.state.gate = new Promise(() => {});
	h.state.specialist.push(reply("間に合いません"));
	const said = await h.say("台座を作って");
	await waitFor(() => h.dialogue.get(said.id)?.status === "completed", {
		timeout: 10_000,
	});
	const run = h.dialogue.get(said.id)!;
	expect(run).toMatchObject({
		status: "completed",
		error: "specialist_turn_timeout",
	});
	expect(answer(h, run)).toBe(FAILED_REPLY);
}, 15_000);

test("a failure outside the notice's codes stays a silent failure", async () => {
	const h = await started();
	const logged = capture();
	h.state.specialist.push(providerFailure("provider_unavailable"));
	const run = await h.ask("台座を作って");
	expect(run).toMatchObject({
		status: "failed",
		error: "provider_unavailable",
		answerMessageId: null,
	});
	// A control the host no longer honours is a cancel: nothing is told either.
	h.state.specialist.push(providerFailure("larm_control_409"));
	const revoked = await h.ask("台座を作って");
	expect(revoked).toMatchObject({
		status: "failed",
		error: "larm_control_409",
		answerMessageId: null,
	});
	expect(logged("dialogue.specialist_turn_failed")).toHaveLength(0);
});

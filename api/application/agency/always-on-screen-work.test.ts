import { expect, test } from "bun:test";
import { agendaFixture, planNothing, type CallKind } from "./always-on.fixture";

/**
 * The agent at a screen-bound specialist's work (spec dedicated-agents-shared-memory-and-3d-agent 2026-12-09 §4.1・
 * §4.9): it does not react to the words the session took, and while the user works at the screen its own calls carry
 * the rule that it only proposes about that work.
 */
const RULE = "利用者は今、画面で作業をしています";

async function firstCall(f: Awaited<ReturnType<typeof agendaFixture>>) {
	for (let i = 0; i < 20 && f.requests.length === 0; i++)
		await f.advance(15_000);
	return f.requests[0];
}

const nothing = (kind: CallKind) =>
	kind === "plan" ? planNothing() : undefined;

test("while the user works at a screen-bound work, the agent's own call carries the rule and the work as data", async () => {
	const f = await agendaFixture({
		script: nothing,
		screenWork: (id) => (id === "ao" ? "3Dモデリング「台座」" : null),
	});
	try {
		await f.start();
		await f.user("user-a");
		const call = (await firstCall(f))!;
		expect(call.system).toContain(RULE);
		expect(call.prompt).toContain(
			"画面で進行中の作業（データ）\n3Dモデリング「台座」",
		);
	} finally {
		await f.close();
	}
});

test("without a screen-bound work the rule is not given", async () => {
	const f = await agendaFixture({ script: nothing, screenWork: () => null });
	try {
		await f.start();
		await f.user("user-a");
		const call = (await firstCall(f))!;
		expect(call.system).not.toContain(RULE);
		expect(call.prompt).not.toContain("画面で進行中の作業");
	} finally {
		await f.close();
	}
});

test("the words a specialist session took are not the agent's to react to; the user's own words are", async () => {
	const f = await agendaFixture({
		script: nothing,
		sessionMessages: new Set(["user-s"]),
	});
	try {
		await f.start();
		await f.user("user-s", "ao", "担当への言葉");
		await f.user("user-a", "ao", "会話への言葉");
		const call = (await firstCall(f))!;
		const input = JSON.stringify([call.system, call.prompt]);
		expect(input).toContain("会話への言葉");
		expect(input).not.toContain("担当への言葉");
	} finally {
		await f.close();
	}
});

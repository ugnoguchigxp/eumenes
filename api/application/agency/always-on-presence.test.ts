import { expect, test } from "bun:test";
import { hash } from "../../domains/capabilities";
import {
	carryAssignments,
	forgetAgenda,
	type AgendaHostSnapshot,
} from "../../domains/dialogue/contracts/agency-always-on";
import { waitFor } from "../../infrastructure/wait-for";
import { imageFixture } from "../media/image.fixture";
import { agendaFixture, composeSay, type CallKind } from "./always-on.fixture";
import { RETURN_GAP_MS } from "./always-on-presence";

/**
 * The user coming back (spec proactive-agent-attention-2026-12-04 §4): after RETURN_GAP_MS without a sign, the agent
 * in charge gathers what it told the conversation meanwhile into one line, once; a start of the server is no return.
 */
type Fixture = Awaited<ReturnType<typeof agendaFixture>>;
const MINUTE = 60_000;
const WELCOME = "おかえりなさい。絵はできています。";

const returns = (f: Fixture) =>
	f.host.thoughts("ao").filter((t) => t.kind === "return");
const assistantLines = (f: Fixture) =>
	f.h.store
		.read(
			(db) =>
				db
					.query(
						"SELECT text FROM messages WHERE conversation_id = 'ao' AND role = 'assistant' ORDER BY rowid",
					)
					.all() as { text: string }[],
		)
		.map((r) => r.text);
const awayCalls = (f: Fixture) =>
	f.calls("compose").filter((r) => JSON.stringify(r).includes('\\"away\\"'));

async function reported(f: Fixture, gate: { resolve(): void }) {
	const run = await f.h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "ao",
		text: "夕焼けの海の絵を描いて",
	});
	const found = f.h.store
		.read((db) => f.port.catalogInTransaction(db))
		.find((c) => c.revisionId.startsWith("toolchain:image.create@"))!;
	expect(
		f.host.dialoguePort.assign!({
			toolchainId: "image.create",
			revisionId: found.revisionId,
			title: found.title,
			request: "夕焼けの海の絵を描いて",
			references: [],
			source: {
				conversationId: "ao",
				messageId: run.inputMessageId,
				runId: run.id,
				request: "夕焼けの海の絵を描いて",
				digest: hash("夕焼けの海の絵を描いて"),
			},
		}),
	).toMatchObject({ status: "accepted" });
	gate.resolve();
	await waitFor(
		async () => {
			await f.advance(5000);
			return assistantLines(f).some((l) =>
				l.includes("夕焼けの海の絵ができました"),
			);
		},
		{ timeout: 20_000 },
	);
}

const sayReport = (kind: CallKind, request: unknown) =>
	kind === "compose"
		? composeSay(
				JSON.stringify(request).includes('\\"away\\"')
					? WELCOME
					: "夕焼けの海の絵ができました。",
			)
		: undefined;

test("back after a while: one line gathers the report told meanwhile, once, with a 👋 thought", async () => {
	const gate = Promise.withResolvers<void>();
	const f = await agendaFixture({
		media: imageFixture("success", gate.promise),
		script: (kind, request) => sayReport(kind, request),
	});
	try {
		await f.start();
		await reported(f, gate);
		expect(f.host.inspect("ao")!.snapshot.awayMaterials).toHaveLength(1);
		await f.advance(RETURN_GAP_MS + 2 * MINUTE);
		await f.gesture();
		expect(returns(f).map((t) => t.text)).toEqual([
			expect.stringMatching(/^戻り: \d+分ぶり（まとめ 1件）$/u),
		]);
		await waitFor(
			async () => {
				await f.advance(1000);
				return assistantLines(f).includes(WELCOME);
			},
			{ timeout: 20_000 },
		);
		expect(awayCalls(f)).toHaveLength(1);
		expect(f.host.inspect("ao")!.snapshot.awayMaterials).toBeUndefined();
		// Signs that follow are no return: nothing more is gathered or said.
		await f.advance(MINUTE);
		await f.gesture();
		await f.voice();
		for (let i = 0; i < 5; i++) await f.advance(5000);
		expect(returns(f)).toHaveLength(1);
		expect(assistantLines(f).filter((l) => l === WELCOME)).toHaveLength(1);
	} finally {
		gate.resolve();
		await f.close();
	}
}, 60_000);

test("a sign while the user is here takes the report off the gathering; a return then has nothing to say", async () => {
	const gate = Promise.withResolvers<void>();
	const f = await agendaFixture({
		media: imageFixture("success", gate.promise),
		script: (kind, request) => sayReport(kind, request),
	});
	try {
		await f.start();
		await reported(f, gate);
		await f.gesture();
		expect(f.host.inspect("ao")!.snapshot.awayMaterials).toBeUndefined();
		await f.advance(RETURN_GAP_MS + MINUTE);
		await f.voice();
		expect(returns(f).map((t) => t.text)).toEqual([
			expect.stringMatching(/^戻り: \d+分ぶり（まとめなし）$/u),
		]);
		for (let i = 0; i < 5; i++) await f.advance(5000);
		expect(awayCalls(f)).toHaveLength(0);
	} finally {
		gate.resolve();
		await f.close();
	}
}, 60_000);

test("a start of the server is no return; the kept last sign measures the next one", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		await f.user("user-a");
		await f.advance(10 * MINUTE);
		await f.gesture();
		expect(returns(f)).toHaveLength(0);
		await f.advance(RETURN_GAP_MS + MINUTE);
		await f.restart();
		await f.host.attend("ao");
		await f.advance(1000);
		expect(returns(f)).toHaveLength(0);
		await f.gesture();
		expect(returns(f)).toHaveLength(1);
	} finally {
		await f.close();
	}
}, 60_000);

test("back with words: the reply tells what was done meanwhile, the agent gathers nothing", async () => {
	const gate = Promise.withResolvers<void>();
	const f = await agendaFixture({
		media: imageFixture("success", gate.promise),
		script: (kind, request) => sayReport(kind, request),
	});
	try {
		await f.start();
		await reported(f, gate);
		await f.advance(RETURN_GAP_MS + MINUTE);
		await f.user("user-back", "ao", "ただいま");
		expect(returns(f).map((t) => t.text)).toEqual([
			expect.stringMatching(/^戻り: \d+分ぶり（返事で伝える）$/u),
		]);
		expect(f.host.inspect("ao")!.snapshot.awayMaterials).toBeUndefined();
		for (let i = 0; i < 5; i++) await f.advance(5000);
		expect(awayCalls(f)).toHaveLength(0);
	} finally {
		gate.resolve();
		await f.close();
	}
}, 60_000);

test("the materials go with what they rest on, and stay through a change of the agency's settings", () => {
	const value: AgendaHostSnapshot = {
		kind: "agenda",
		version: 1,
		revision: 3,
		agent: {
			version: 1,
			items: [],
		} as unknown as AgendaHostSnapshot["agent"],
		tickets: [],
		notes: [],
		awayMaterials: [
			{ messageId: "agency:s:t2", refs: ["user-b"], kind: "question" },
			{ messageId: "agency:s:t1", refs: ["user-a", "note:n1"], kind: "report" },
		],
	};
	expect(
		forgetAgenda(value, new Set(["user-a"])).awayMaterials?.map(
			(m) => m.messageId,
		),
	).toEqual(["agency:s:t2"]);
	expect(
		forgetAgenda(value, new Set(["agency:s:t2"])).awayMaterials?.map(
			(m) => m.messageId,
		),
	).toEqual(["agency:s:t1"]);
	// The notes do not outlive a change of the settings: a line resting on one goes with them.
	expect(carryAssignments(value)?.awayMaterials).toEqual([
		value.awayMaterials![0]!,
	]);
	expect(carryAssignments({ ...value, awayMaterials: undefined })).toBeNull();
});

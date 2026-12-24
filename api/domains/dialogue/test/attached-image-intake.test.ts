import { handoff } from "./generation.fixture";
import { afterEach, expect, test } from "bun:test";
import sharp from "sharp";
import type { ToolchainCard } from "../../capabilities";
import type { AssignmentRequest } from "../contracts";
import { workIntake } from "../repository/work-intake";
import { choice, IMAGE, setup, type Harness } from "./generation.fixture";
import { fakeResources } from "./resource.fixture";

const reader: ToolchainCard = {
	...IMAGE,
	id: "fake.reader",
	revisionId: "toolchain:fake.reader@1",
	execution: "task",
	title: "画像確認",
	summary: "指定した1枚を確認する",
	taskInputs: { type: "object", additionalProperties: false },
};
const question = "確認する画像を1枚指定してください。";
let h: Harness | undefined;
afterEach(async () => {
	await h?.close();
	h = undefined;
});

async function fixture(route: "local" | "silent" | "joint" = "local") {
	const resources = fakeResources();
	const uris = new Map<string, string>();
	const assigned: AssignmentRequest[] = [];
	const harness = await setup({
		...(route === "local"
			? {}
			: { codexThread: () => "fixture", window: 258400 }),
		jointCodexIntake: route === "joint",
		cards: [reader],
		resources: resources.access,
		sharedFiles: {
			async inputUris({ attachmentIds }) {
				return attachmentIds.flatMap((id) => uris.get(id) ?? []);
			},
			attachmentUri: (id) => uris.get(id) ?? "",
			recentUris: () => [...uris.values()].reverse(),
		},
		agency: {
			servesRepliesInTransaction: () => true,
			assign: () => {
				throw new Error("use_receipt");
			},
			assignWorkInTransaction(_db, assignment) {
				return {
					status: "accepted",
					id: "accepted",
					committed: () => {
						assigned.push(assignment);
					},
				};
			},
		},
		taskInTransaction: () => ({
			referenceRequirement: {
				question,
				validInTransaction: (_db, id, refs) =>
					id === "main" && refs.length === 1 && uris.has(refs[0]!.id),
			},
			startInTransaction() {
				throw new Error("not_started");
			},
			controlInTransaction() {
				throw new Error("not_started");
			},
			viewInTransaction: () => null,
		}),
	});
	h = harness;
	async function attach(shared = true, background = "red") {
		const png = await sharp({
			create: { width: 2, height: 2, channels: 3, background },
		})
			.png()
			.toBuffer();
		const { id } = await harness.conversation.uploadAttachment(
			"main",
			crypto.randomUUID(),
			new File([png], "same.png", { type: "image/png" }),
		);
		if (shared) uris.set(id, resources.make("scratch", id, "same.png"));
		return id;
	}
	async function say(text: string, attachmentIds: string[]) {
		const run = await harness.dialogue.submit({
			conversationId: "main",
			requestId: crypto.randomUUID(),
			text,
			attachmentIds,
		});
		const done = await harness.dialogue.waitForTerminal(run.id, {
			timeoutMs: 5000,
		});
		expect({ status: done?.status, error: done?.error }).toEqual({
			status: "completed",
			error: null,
		});
		return run.id;
	}
	return { h: harness, assigned, attach, say, resources };
}

test("a one-character image answer is adopted intact in a single generation", async () => {
	const { h, assigned, attach, say } = await fixture("silent");
	const id = await attach();
	h.state.steps.push({ text: "赤" });
	const run = await say("この色は？", [id]);
	expect(h.state.calls).toHaveLength(1);
	expect(
		h.state.calls[0]?.messages.flatMap((m) => m.images ?? []),
	).toHaveLength(1);
	expect(h.dialogue.answerText(run)).toBe("赤");
	expect(assigned).toHaveLength(0);
});

test("the silent intake distinguishes this upload from identical words about shared images, without sending bytes to the detailed classifier", async () => {
	const { h, assigned, attach, say } = await fixture("silent");
	const text = "こちらの画像を見てください";
	const ids = [await attach(), await attach(false), await attach()];
	const answer = () =>
		h.state.steps.push(handoff, choice({ decision: { reply: true } }), {
			text: "赤い正方形です。",
		});
	answer();
	await say(text, ids);
	answer();
	await h.say(text);
	const calls = h.state.calls;
	expect(
		calls.map((call) => call.messages.flatMap((m) => m.images ?? []).length),
	).toEqual([3, 0, 3, 0, 0, 0]);
	const current = JSON.parse(calls[1]!.messages[1]!.content);
	expect(current.currentImages).toEqual({
		sourceOffset: 0,
		count: 3,
		refs: ["a1", null, "a2"],
	});
	expect(calls[1]!.messages[1]!.content).not.toContain(ids[0]!);
	const past = JSON.parse(calls[4]!.messages[1]!.content);
	expect(past.currentImages).toBeUndefined();
	expect(past.resources.sort()).toEqual(["a1", "a2"]);
	expect(assigned).toHaveLength(0);
});

test("the joint reply gets matching attachment numbers in its one model call", async () => {
	const { h, assigned, attach, say } = await fixture("joint");
	const ids = [await attach(false), await attach()];
	h.state.steps.push({ text: "どちらも赤い正方形です。" });
	await say("2枚の印象を教えて", ids);
	expect(h.state.calls).toHaveLength(1);
	const call = h.state.calls[0]!;
	expect(JSON.parse(call.wire!).intake.currentImages).toEqual({
		sourceOffset: 0,
		count: 2,
		refs: [null, "a1"],
	});
	expect(call.messages.flatMap((m) => m.images ?? [])).toHaveLength(2);
	expect(assigned).toHaveLength(0);
});

test.each(["local", "silent", "joint"] as const)(
	"the reply distinguishes this turn's pixels from descriptions of identically named attachments (%s)",
	async (route) => {
		const { h, assigned, attach, say } = await fixture(route);
		const previous = [await attach(), await attach(true, "yellow")];
		const newest = await attach(false, "blue");
		const caption = "この画像を見てください";
		const description = "赤と黄色の画像です。";
		function reply(text: string) {
			h.state.steps.push({ text });
		}
		const sent = () => h.state.calls.at(-1)!;
		const currentImageLine = (text: string) =>
			text.split("\n").find((line) => line.includes("今回の実画像（添付順）"));
		reply(description);
		const firstRun = h.dialogue.get(await say(caption, previous))!;
		expect(
			sent().messages.flatMap((message) => message.images ?? []),
		).toHaveLength(2);
		expect(currentImageLine(sent().messages.at(-1)!.content)).toContain(
			`添付画像="${previous[0]}", "${previous[1]}"`,
		);

		reply("青い画像です。");
		const latestRun = h.dialogue.get(await say(caption, [newest]))!;
		const pictured = sent().messages.filter(
			(message) => message.images?.length,
		);
		expect(pictured).toHaveLength(1);
		expect(pictured[0]!.sourceMessageId).toBe(latestRun.inputMessageId);
		expect(pictured[0]!.images).toHaveLength(1);
		const pixels = await sharp(pictured[0]!.images![0]!.bytes).raw().toBuffer();
		expect([...pixels]).toEqual([0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255]);
		const current = currentImageLine(pictured[0]!.content);
		expect(current).toContain(latestRun.inputMessageId);
		expect(current).toContain(newest);
		for (const id of previous) expect(current).not.toContain(id);
		const oldAnswer = sent().messages.find(
			(message) =>
				message.role === "assistant" && message.content.includes(description),
		);
		expect(oldAnswer?.content).toContain(firstRun.inputMessageId);
		for (const id of previous) expect(oldAnswer?.content).toContain(id);
		expect(oldAnswer?.content).not.toContain(newest);
		if (route !== "local") {
			const wire = JSON.parse(sent().wire!);
			expect(currentImageLine(wire.state)).toBe(current);
			expect(wire.imageReferences).toEqual([
				{ log: wire.current[0], images: [1] },
			]);
		}

		reply("前は赤と黄色で、直前は青でした。");
		await say("さっきの画像はそれぞれ何色でしたか", []);
		expect(sent().messages.flatMap((message) => message.images ?? [])).toEqual(
			[],
		);
		const followUp = sent().messages.at(-1)!.content;
		expect(currentImageLine(followUp)).toBeUndefined();
		expect(followUp).toContain("今回の実画像: なし");
		expect(
			followUp
				.split("\n")
				.filter((line) => line.startsWith("直前の返答に対応する添付画像:")),
		).toEqual([
			`直前の返答に対応する添付画像: 元発言="${latestRun.inputMessageId}" 添付画像="${newest}"`,
		]);
		expect(
			sent().messages.find(
				(message) =>
					message.role === "assistant" &&
					message.content.includes("青い画像です。"),
			)?.content,
		).toContain(`元発言="${latestRun.inputMessageId}" 添付画像="${newest}"`);
		expect(assigned).toHaveLength(0);
	},
);

function request(text: string, refs?: readonly string[], basis = "user") {
	return choice({
		choice: "execute",
		kind: "feature",
		query: reader.id,
		authority: text,
		basis,
		request: "画像を確認してください",
		resources: refs,
	});
}

test("an explicit request for the second attachment goes to the reader once without clarification", async () => {
	const { h, assigned, attach, say } = await fixture();
	const first = await attach();
	const second = await attach();
	const text = "画像確認の担当に2枚目の確認を依頼して";
	h.state.steps.push(handoff, request(text, ["a2"]));
	await say(text, [first, second]);
	expect(assigned).toHaveLength(1);
	expect(assigned[0]!.references.map((r) => r.id)).toEqual([second]);
	expect(h.state.calls).toHaveLength(2);
});

test.each([{ refs: undefined }, { refs: ["a1", "a2"] }])(
	"a missing or ambiguous reference asks before acceptance, then resumes exactly once (%j)",
	async ({ refs }) => {
		const { h, assigned, attach, say } = await fixture();
		const first = await attach();
		const second = await attach();
		const text = "画像確認の担当に依頼します";
		h.state.steps.push(handoff, request(text, refs));
		const runId = await say(text, [first, second]);
		expect(h.dialogue.answerText(runId)).toBe(question);
		expect(h.store.read((db) => workIntake(db, runId)?.state)).toBe("waiting");
		expect(assigned).toHaveLength(0);
		const answer = "2枚目をお願いします";
		h.state.steps.push(handoff, request(answer, ["a2"], "answer"));
		const resumed = await h.say(answer);
		expect(assigned).toHaveLength(1);
		expect(assigned[0]!.references.map((r) => r.id)).toEqual([second]);
		const initial = h.dialogue.get(runId)!;
		expect(assigned[0]!.basisRefs).toEqual([
			resumed.inputMessageId,
			initial.answerMessageId!,
			initial.inputMessageId,
		]);
		expect(h.store.read((db) => workIntake(db, resumed.id)?.id)).toBe(runId);
	},
);

test("an expired shared file is not replaced by the other attachment", async () => {
	const { h, assigned, attach, say, resources } = await fixture();
	const first = await attach();
	const second = await attach();
	h.state.steps.push({ text: "受け取りました。" });
	await say("2枚の画像です", [first, second]);
	resources.remove(second);
	h.state.steps.push(
		handoff,
		choice({ choice: "reply" }),
		{ calls: [{ name: "find_toolchain", args: { query: "画像確認" } }] },
		{
			calls: [
				{
					name: "delegate",
					args: {
						toolchain: reader.id,
						request: "2枚目を確認してください",
						refs: ["a2"],
					},
				},
			],
		},
		{ text: question },
	);
	await say("2枚目の確認を担当に頼んで", []);
	const response = h.state.calls
		.at(-1)!
		.messages.filter((m) => String(m.role) === "tool")
		.at(-1)!;
	expect(JSON.parse(response.content)).toMatchObject({
		delegated: false,
		code: "references_required",
		question,
	});
	expect(assigned).toHaveLength(0);
});

test("a delegate from talk cannot bypass the registered reference requirement", async () => {
	const { h, assigned } = await fixture();
	h.state.steps.push(
		handoff,
		choice({ choice: "reply" }),
		{ calls: [{ name: "find_toolchain", args: { query: "画像確認" } }] },
		{
			calls: [
				{
					name: "delegate",
					args: { toolchain: reader.id, request: "確認してください" },
				},
			],
		},
		{ text: question },
	);
	await h.say("画像の確認を担当に頼んで");
	const response = h.state.calls
		.at(-1)!
		.messages.filter((m) => String(m.role) === "tool")
		.at(-1)!;
	expect(JSON.parse(response.content)).toMatchObject({
		delegated: false,
		code: "references_required",
		question,
	});
	expect(assigned).toHaveLength(0);
});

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
	async function attach(shared = true) {
		const png = await sharp({
			create: { width: 2, height: 2, channels: 3, background: "red" },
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

test("the silent intake distinguishes this upload from identical words about shared images, without sending bytes", async () => {
	const { h, assigned, attach, say } = await fixture("silent");
	const text = "こちらの画像を見てください";
	const ids = [await attach(), await attach(false), await attach()];
	const answer = () =>
		h.state.steps.push(choice({ decision: { reply: true } }), {
			text: "赤い正方形です。",
		});
	answer();
	await say(text, ids);
	answer();
	await h.say(text);
	const calls = h.state.calls;
	expect(
		calls.map((call) => call.messages.flatMap((m) => m.images ?? []).length),
	).toEqual([0, 3, 0, 0]);
	const current = JSON.parse(calls[0]!.messages[1]!.content);
	expect(current.currentImages).toEqual({
		sourceOffset: 0,
		count: 3,
		refs: ["a1", null, "a2"],
	});
	expect(calls[0]!.messages[1]!.content).not.toContain(ids[0]!);
	const past = JSON.parse(calls[2]!.messages[1]!.content);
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
	h.state.steps.push(request(text, ["a2"]));
	await say(text, [first, second]);
	expect(assigned).toHaveLength(1);
	expect(assigned[0]!.references.map((r) => r.id)).toEqual([second]);
	expect(h.state.calls).toHaveLength(1);
});

test.each([{ refs: undefined }, { refs: ["a1", "a2"] }])(
	"a missing or ambiguous reference asks before acceptance, then resumes exactly once (%j)",
	async ({ refs }) => {
		const { h, assigned, attach, say } = await fixture();
		const first = await attach();
		const second = await attach();
		const text = "画像確認の担当に依頼します";
		h.state.steps.push(request(text, refs));
		const runId = await say(text, [first, second]);
		expect(h.dialogue.answerText(runId)).toBe(question);
		expect(h.store.read((db) => workIntake(db, runId)?.state)).toBe("waiting");
		expect(assigned).toHaveLength(0);
		const answer = "2枚目をお願いします";
		h.state.steps.push(request(answer, ["a2"], "answer"));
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
	h.state.steps.push(choice({ choice: "reply" }), { text: "受け取りました。" });
	await say("2枚の画像です", [first, second]);
	resources.remove(second);
	h.state.steps.push(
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

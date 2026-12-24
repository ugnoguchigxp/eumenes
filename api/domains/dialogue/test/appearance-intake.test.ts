import { expect, test } from "bun:test";
import sharp from "sharp";
import { waitFor } from "../../../infrastructure/wait-for";
import { defaults } from "../../settings";
import { agencyWith, choice, setup } from "./generation.fixture";
import { appearanceProposal } from "../service/memory-tool";

const appearance = {
	image: "i1",
	person: "全体",
	form: "天文時計",
	traits: "星の形の振り子と三本の針",
	variant: "青い台座",
	quote: "この天文時計もあなたです",
};
const projects = { ongoing: true, awaitingAnswer: false };
const agency = agencyWith({
	servesRepliesInTransaction: () => true,
	assignWorkInTransaction: () => {
		throw Error("unexpected_work");
	},
});
async function start(codex = false) {
	const h = await setup({
		settings: defaults({}),
		agency,
		memory: true,
		...(codex && { codexThread: () => "teaching-thread" }),
	});
	const png = await sharp({
		create: { width: 4, height: 4, channels: 3, background: "gold" },
	})
		.png()
		.toBuffer();
	const image = await h.conversation.uploadAttachment(
		"main",
		crypto.randomUUID(),
		new File([png], "example.png", { type: "image/png" }),
	);
	const sent = {
		conversationId: "main",
		requestId: crypto.randomUUID(),
		text: appearance.quote + "。",
		attachmentIds: [image.id],
	};
	const facts = () =>
		h.store.read(
			(db) =>
				h.memory!.agentFacts.view(db, "elsewhere", {}, { all: true }).facts,
		);
	const offer = { calls: [{ name: "request_intake", args: { appearance } }] };
	return { h, sent, image, offer, facts };
}
for (const codex of [false, true]) {
	test(`the first teaching reaches memory only after acceptance and the model sees the result, prepared threads=${codex}`, async () => {
		const { h, sent, offer, facts, image } = await start(codex);
		try {
			h.state.steps.push(
				offer,
				choice(codex ? { decision: { reply: true } } : { choice: "reply" }),
				{ text: "星の振り子を覚えました。" },
			);
			const gate = Promise.withResolvers<void>();
			h.state.gate = gate.promise;
			const run = await h.dialogue.submit(sent);
			try {
				await waitFor(() => h.state.calls.length > 0);
				expect(facts()).toEqual([]);
				expect(h.state.calls[0]!.tools).toContain("request_intake");
				expect(JSON.stringify(h.state.calls[0]!.toolDefinitions)).toContain(
					"appearance",
				);
			} finally {
				h.state.gate = null;
				gate.resolve();
			}
			const final = await h.dialogue.waitForTerminal(run.id, {
				timeoutMs: 5000,
			});
			expect(final?.status).toBe("completed");
			expect(h.dialogue.answerText(run.id)).toBe("星の振り子を覚えました。");
			expect(h.state.calls).toHaveLength(3);
			const messages = h.state.calls.at(-1)!.messages;
			expect(
				messages
					.filter((m) => String(m.role) === "tool")
					.map((m) => JSON.parse(m.content)),
			).toEqual([
				{ accepted: true, status: "applied", recognition: "visual_clues" },
			]);
			expect(facts()).toHaveLength(1);
			expect(facts()[0]).toMatchObject({
				picture: image.digest,
				form: appearance.form,
				traits: appearance.traits,
				variant: appearance.variant,
			});
			expect(h.memory!.list()).toEqual([]);
		} finally {
			await h.close();
		}
	});
}
test("the proposal schema allows only a positive example from this attachment", () => {
	expect(appearanceProposal.safeParse(appearance).success).toBeTrue();
	for (const invalid of [
		{ image: "pi1" },
		{ traits: "" },
		{ form: "" },
		{ quote: "" },
		{ alias: "任意" },
		{ action: "forget" },
		{ negated: true },
		{ agentRef: "s1" },
		{ wholeForm: true },
		{ target: "user" },
	])
		expect(
			appearanceProposal.safeParse({ ...appearance, ...invalid }).success,
		).toBeFalse();
});
test("a text-only project preview cannot send a teaching before its picture is admitted", async () => {
	const { h, sent, offer, facts } = await start();
	try {
		h.state.steps.push(offer);
		await expect(
			h.dialogue.openingIntent(
				{ ...sent, attachmentIds: [] },
				projects,
				new AbortController().signal,
			),
		).rejects.toThrow("invalid_output");
		expect(facts()).toEqual([]);
		expect(h.conversation.get("main").messages).toHaveLength(0);
	} finally {
		await h.close();
	}
});

test("a disabled memory never offers the teaching and never retains it after enabling again", async () => {
	const { h, sent, facts } = await start();
	try {
		await h.memory!.setEnabled(false);
		h.state.steps.push({ text: "この会話で拝見しました。" });
		const run = await h.dialogue.submit(sent);
		expect(
			(await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 }))?.status,
		).toBe("completed");
		expect(JSON.stringify(h.state.calls[0]!.toolDefinitions)).not.toContain(
			"appearance",
		);
		await h.memory!.setEnabled(true);
		expect(facts()).toEqual([]);
	} finally {
		await h.close();
	}
});
for (const [label, change] of [
	["an invented user quote", { quote: "原文にない本人発言" }],
	["an attachment the model did not see", { image: "i2" }],
] as const)
	test(`a teaching cannot write using ${label}`, async () => {
		const { h, sent, facts } = await start();
		try {
			h.state.steps.push(
				{
					calls: [
						{
							name: "request_intake",
							args: {
								appearance: { ...appearance, ...change },
							},
						},
					],
				},
				choice({ choice: "reply" }),
			);
			const run = await h.dialogue.submit(sent);
			const done = await h.dialogue.waitForTerminal(run.id, {
				timeoutMs: 5000,
			});
			expect(done).toBeDefined();
			expect(facts()).toEqual([]);
			expect(h.memory!.list()).toEqual([]);
		} finally {
			await h.close();
		}
	});

test("a revoked first receipt cannot hand a teaching to memory", async () => {
	const { h, sent, offer, facts } = await start();
	try {
		h.state.steps.push(offer, choice({ choice: "reply" }));
		h.state.receiptAllowed = false;
		const run = await h.dialogue.submit(sent);
		const done = await h.dialogue.waitForTerminal(run.id, { timeoutMs: 5000 });
		expect(done?.status).toBe("failed");
		expect(h.state.calls).toHaveLength(1);
		expect(facts()).toEqual([]);
		expect(h.memory!.list()).toEqual([]);
	} finally {
		await h.close();
	}
});

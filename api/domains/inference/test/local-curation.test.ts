import { afterEach, expect, test } from "bun:test";
import { readChatResponse } from "../../../infrastructure/chat-stream";
import { cleanup, setup, freshSignal, messages } from "./inference.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test.each([
	{ finish: null, expected: "network_unavailable" },
	{ finish: "length", expected: "chat_stream_incomplete" },
])(
	"curation distinguishes an interrupted stream from the output limit ($expected)",
	async ({ finish, expected }) => {
		const h = await setup({
			local: async (_messages, signal) => {
				const data = {
					choices: [
						{ delta: { content: '{"entries":' }, finish_reason: finish },
					],
				};
				const response = new Response(
					`data: ${JSON.stringify(data)}\n\n${finish ? "data: [DONE]\n\n" : ""}`,
					{
						headers: { "content-type": "text/event-stream" },
					},
				);
				return (await readChatResponse(response, signal)).text;
			},
		});
		const saved = h.settings.get();
		saved.larm.baseUrl = "http://127.0.0.1:9001";
		saved.curationLarmProfile = "fixture-curator";
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: saved.revision,
			settings: saved,
			keys: [],
		});
		const id = await h.store.write((db) => {
			const deadline = Date.now() + 20_000;
			return h.inference.captureBackgroundControlInTransaction(db, {
				taskId: "steward",
				decisionId: "fixture-stream",
				authorityEpoch: 1,
				executionGeneration: 1,
				deadline,
				taskDeadline: deadline,
				maxOutputTokens: 100,
				route: "curation",
			});
		});
		await expect(
			h.inference.executeControl(id, messages, freshSignal()),
		).rejects.toThrow(expected);
		expect(h.calls).toEqual([]);
	},
);

test("curation freezes its own LARM route and cannot borrow the conversation's cloud fallback", async () => {
	let offline = false;
	const h = await setup({
		local: async () => {
			if (offline) throw new Error("network_unavailable");
			return '{"entries":[]}';
		},
	});
	const edit = async (
		change: (saved: ReturnType<typeof h.settings.get>) => void,
	) => {
		const saved = h.settings.get();
		change(saved);
		return h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: saved.revision,
			settings: saved,
			keys: [],
		});
	};
	await edit((saved) => {
		saved.larm.baseUrl = "http://127.0.0.1:9001";
		saved.larm.profile = "fixture-main";
	});
	const capture = () =>
		h.store.write((db) => {
			const deadline = Date.now() + 20_000;
			return h.inference.captureBackgroundControlInTransaction(db, {
				taskId: "steward",
				decisionId: crypto.randomUUID(),
				authorityEpoch: 1,
				executionGeneration: 1,
				deadline,
				taskDeadline: deadline,
				maxOutputTokens: 100,
				route: "curation",
			});
		});
	await expect(capture()).rejects.toThrow("larm_profile_missing");
	await edit((saved) => {
		saved.curationLarmProfile = "fixture-curator";
	});
	const one = await capture();
	const main = await h.store.write((db) =>
		h.inference.captureInTransaction(
			db,
			"conversation",
			"llm",
			Date.now() + 20_000,
		),
	);
	await h.inference.executeRequest(main, messages, freshSignal());
	await edit((saved) => {
		saved.larm.profile = "fixture-main-new";
	});
	const receipt = await h.inference.executeControl(
		one,
		messages,
		freshSignal(),
	);
	expect(h.seen.map((s) => s.profile)).toEqual([
		"fixture-main",
		"fixture-curator",
	]);
	expect(
		await h.store.write((db) => h.inference.acceptInTransaction(db, receipt)),
	).toBe(true);

	const obsolete = await capture();
	const obsoleteReceipt = await h.inference.executeControl(
		obsolete,
		messages,
		freshSignal(),
	);
	await edit((saved) => {
		saved.curationLarmProfile = null;
	});
	await edit((saved) => {
		saved.curationLarmProfile = "fixture-curator";
	});
	expect(
		await h.store.write((db) =>
			h.inference.acceptInTransaction(db, obsoleteReceipt),
		),
	).toBe(false);

	const duringOutage = await capture();
	offline = true;
	await expect(
		h.inference.executeControl(duringOutage, messages, freshSignal()),
	).rejects.toThrow("network_unavailable");
	expect(h.calls).toEqual([]);
});

test("a bounded review includes thinking in the captured limit, while normal curation keeps its allowance", async () => {
	const limits: number[] = [];
	const progress: string[] = [];
	const h = await setup({
		local: async (_messages, _signal, options) => {
			limits.push(options?.maxOutputTokens ?? 0);
			return "{}";
		},
		localStream: async (_messages, _signal, _delta, options) => {
			limits.push(options?.maxOutputTokens ?? 0);
			options?.onGeneration?.("started");
			return "{}";
		},
	});
	const saved = h.settings.get();
	saved.larm.baseUrl = "http://127.0.0.1:9001";
	saved.curationLarmProfile = "fixture-curator";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: saved.revision,
		settings: saved,
		keys: [],
	});
	for (const bounded of [true, false]) {
		const deadline = Date.now() + 90000;
		const id = await h.store.write((db) =>
			h.inference.captureBackgroundControlInTransaction(db, {
				taskId: "steward",
				decisionId: crypto.randomUUID(),
				authorityEpoch: 1,
				executionGeneration: 1,
				deadline,
				taskDeadline: deadline,
				maxOutputTokens: 1200,
				route: "curation",
				structuredOutput: true,
			}),
		);
		const receipt = await h.inference.executeControl(
			id,
			messages,
			freshSignal(),
			undefined,
			{
				sessionRole: "auxiliary",
				yields: true,
				...(bounded
					? {
							limitIncludesReasoning: true,
							onGeneration: (event: string) => progress.push(event),
						}
					: {}),
			},
		);
		expect(
			await h.store.write((db) => h.inference.acceptInTransaction(db, receipt)),
		).toBe(true);
	}
	expect(limits).toEqual([1200, 11200]);
	expect(progress).toEqual(["started"]);
	expect(h.calls).toEqual([]);
});

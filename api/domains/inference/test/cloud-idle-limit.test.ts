import { afterEach, expect, test } from "bun:test";
import { cleanup, messages, setup } from "./inference.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

/** A streamed chat answer whose pieces arrive after the given pauses (the fixture's cloud attempt limit is 1 s). */
function paced(pieces: string[], pausesMs: number[]) {
	return (async (_url: unknown, init?: RequestInit) => {
		const signal = init?.signal;
		const encoder = new TextEncoder();
		const body = new ReadableStream<Uint8Array>({
			async start(controller) {
				for (const [i, piece] of pieces.entries()) {
					await Bun.sleep(pausesMs[i] ?? 0);
					if (signal?.aborted) {
						controller.error(signal.reason);
						return;
					}
					controller.enqueue(
						encoder.encode(
							`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: piece } }] })}\n\n`,
						),
					);
				}
				controller.enqueue(encoder.encode("data: [DONE]\n\n"));
				controller.close();
			},
		});
		return new Response(body, {
			headers: { "content-type": "text/event-stream" },
		});
	}) as typeof fetch;
}

async function streamed(h: Awaited<ReturnType<typeof setup>>) {
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(
			db,
			`conversation:${crypto.randomUUID()}`,
			"llm",
			Date.now() + 10_000,
		),
	);
	const pieces: string[] = [];
	const receipt = h.inference.executeStream!(
		id,
		messages,
		AbortSignal.timeout(8000),
		(text) => {
			pieces.push(text);
		},
	);
	return { receipt, pieces };
}

test("a cloud answer that keeps writing past the attempt limit is not cut while it writes", async () => {
	const h = await setup({
		fetch: paced(["a", "b", "c", "d", "e"], [0, 400, 400, 400, 400]),
	});
	const { receipt, pieces } = await streamed(h);
	expect((await receipt).value).toBe("abcde");
	expect(pieces.join("")).toBe("abcde");
});

test("a cloud answer that goes silent for the attempt limit still ends", async () => {
	const h = await setup({ fetch: paced(["a", "b"], [0, 3000]) });
	const started = Date.now();
	const { receipt } = await streamed(h);
	await expect(receipt).rejects.toThrow("local_timeout");
	expect(Date.now() - started).toBeLessThan(2500);
});

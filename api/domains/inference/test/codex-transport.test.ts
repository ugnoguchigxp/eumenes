import { expect, test } from "bun:test";
import { encodeCodexRequest } from "../adapters/codex-transport";
import {
	checkCodexImageRequest,
	CLOUD_IMAGE_LIMITS,
} from "../service/cloud-images";

test("turn framing measures the exact parameter bytes in a single serialization", () => {
	const method = "turn/start";
	const input = [{ type: "text", text: '発言🙂\n"\\\ud800' }];
	const params = { threadId: "t", input, effort: undefined };
	for (const id of [1, 99, 1000]) {
		let visits = 0;
		const sizes: number[] = [];
		const packet = encodeCodexRequest(
			id,
			method,
			{
				...params,
				input: {
					toJSON() {
						visits++;
						return input;
					},
				},
			},
			(bytes) => sizes.push(bytes),
		);
		expect(visits).toBe(1);
		expect(sizes).toEqual([Buffer.byteLength(JSON.stringify(params))]);
		expect(packet).toBe(JSON.stringify({ id, method, params }) + "\n");
	}
});

test("a preflight rejection prevents a writable packet", () => {
	const cancel = new AbortController();
	cancel.abort(new Error("cancelled"));
	expect(() =>
		encodeCodexRequest(1, "turn/start", {}, () =>
			cancel.signal.throwIfAborted(),
		),
	).toThrow("cancelled");
});

test("the image budget includes the exact merged header up to its last UTF-8 byte", () => {
	const header = { model: "fixture", instructions: '説明\n"🙂' };
	const params = {
		threadId: "t",
		input: [{ type: "image", url: "data:image/png;base64," }],
	};
	const remaining =
		CLOUD_IMAGE_LIMITS.maxRequestBytes -
		Buffer.byteLength(JSON.stringify({ ...header, ...params }));
	encodeCodexRequest(10, "turn/start", params, (bytes) => {
		expect(() =>
			checkCodexImageRequest(header, bytes + remaining),
		).not.toThrow();
		expect(() => checkCodexImageRequest(header, bytes + remaining + 1)).toThrow(
			"body_too_large",
		);
	});
});

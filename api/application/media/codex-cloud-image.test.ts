import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCodexCloudImage } from "./codex-cloud-image";
import { png } from "./image.fixture";
import {
	cloudImageDirectoryEnv,
	cloudImageKeyEnv,
	imageBytesName,
	imageReceiptName,
	imageRequestFile,
	imageRequestName,
	requestOpenAiImage,
} from "./openai-image-request";

const env = {
	PATH: "/bin:/usr/bin",
	HOME: "/home/fixture",
	EUMENES_API_TOKEN: "fixture-private-token",
};
const model = "fixture-image-model";
const connection = {
	id: crypto.randomUUID(),
	name: "Fixture Images API",
	kind: "openai-compatible",
	baseUrl: "https://api.openai.com/v1",
	enabled: true,
	epoch: 1,
	envRef: null,
} as const;
const settings = {
	get: () => ({
		connections: [connection],
		cloudImage: {
			connectionId: connection.id,
			defaultModel: model,
			models: [{ id: model, label: "fixture-name" }],
		},
	}),
	credential: () => "fixture-images-key",
};
const prompt = "a small illustration";
const call = () => ({
	prompt,
	format: "png" as const,
	deadline: Date.now() + 30_000,
	signal: new AbortController().signal,
});
const bytes = png(24, 16);

test("the isolated Codex turn sees only the image tool and accepts an image from its own saved receipt", async () => {
	let temporary = "";
	const port = createCodexCloudImage(env, "sh", settings, async (input) => {
		temporary = input.env[cloudImageDirectoryEnv]!;
		expect(input.webSearch).toBe("disabled");
		expect(input.env).not.toHaveProperty("EUMENES_API_TOKEN");
		expect(input.env[cloudImageKeyEnv]).toBe("fixture-images-key");
		expect(input.config?.mcp_servers).toEqual({
			images: expect.objectContaining({
				enabled_tools: ["generate"],
				default_tools_approval_mode: "prompt",
				tools: { generate: { approval_mode: "approve" } },
				required: true,
				env_vars: [cloudImageDirectoryEnv, cloudImageKeyEnv],
			}),
		});
		expect(JSON.stringify(input.config)).not.toContain("fixture-images-key");
		expect(JSON.parse(input.prompt)).toEqual({ model, prompt });
		const request = imageRequestFile.parse(
			JSON.parse(await readFile(join(temporary, imageRequestName), "utf8")),
		);
		expect(request).toMatchObject({ model, prompt, format: "png" });
		await writeFile(join(temporary, imageBytesName), bytes);
		await writeFile(
			join(temporary, imageReceiptName),
			JSON.stringify({ modelId: model }),
		);
		return { text: "irrelevant prose", searches: 0, usage: null };
	});
	const choice = port.resolve("fixture-name")!;
	expect(choice.model).toBe(model);
	const saved = await port.generate({ ...call(), choice });
	expect(saved).toMatchObject({ width: 24, height: 16, mime: "image/png" });
	expect(new Uint8Array(saved.bytes)).toEqual(bytes);
	expect(existsSync(temporary)).toBe(false);
});

test("a Codex answer cannot replace a missing or mismatched image receipt", async () => {
	for (const modelId of [null, "other-model"]) {
		const port = createCodexCloudImage(env, "sh", settings, async ({ env }) => {
			if (modelId)
				await writeFile(
					join(env[cloudImageDirectoryEnv]!, imageReceiptName),
					JSON.stringify({ modelId }),
				);
			return { text: "saved", searches: 0, usage: null };
		});
		await expect(
			port.generate({ ...call(), choice: port.resolve()! }),
		).rejects.toThrow(
			modelId ? "cloud_image_invalid_response" : "cloud_image_tool_not_called",
		);
	}
});

test("the Images API receives the resolved model once and its error body stays private", async () => {
	const request = { ...call(), model };
	let requests = 0;
	const fetcher = async (_url: string, init: RequestInit) => {
		requests++;
		expect(init?.method).toBe("POST");
		expect(JSON.parse(String(init?.body))).toEqual({
			model,
			prompt,
			output_format: "png",
			n: 1,
		});
		return Response.json(
			{ error: { message: "fixture provider body" } },
			{ status: 403 },
		);
	};
	await expect(
		requestOpenAiImage(request, "fixture-images-key", request.signal, fetcher),
	).rejects.toThrow("cloud_image_authentication_failed");
	expect(requests).toBe(1);
});

test("an expired image request is rejected before any Images API call", async () => {
	const request = { ...call(), model, deadline: Date.now() - 1 };
	let requests = 0;
	const fetcher = async () => {
		requests++;
		return Response.json({ data: [] });
	};
	await expect(
		requestOpenAiImage(request, "fixture-images-key", request.signal, fetcher),
	).rejects.toThrow("deadline_exceeded");
	expect(requests).toBe(0);
});

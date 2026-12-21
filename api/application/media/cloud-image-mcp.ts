import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
	cloudImageDirectoryEnv,
	cloudImageKeyEnv,
	imageBytesName,
	imageError,
	imageReceiptName,
	imageRequestFile,
	imageRequestName,
	imageToolInput,
	requestOpenAiImage,
} from "./openai-image-request";

const directory = process.env[cloudImageDirectoryEnv];
const key = process.env[cloudImageKeyEnv];
if (!directory || !key) process.exit(2);
const request = imageRequestFile.parse(
	JSON.parse(await readFile(join(directory, imageRequestName), "utf8")),
);
const disconnect = new AbortController();
process.stdin.once("end", () => disconnect.abort());
const server = new McpServer({ name: "images", version: "1.0.0" });
let attempted = false;
server.registerTool(
	"generate",
	{
		description:
			"Generate the authorized image once with the model and prompt supplied by the host.",
		inputSchema: imageToolInput,
	},
	async (input, context) => {
		const reply = (value: object, isError = false) => ({
			content: [{ type: "text" as const, text: JSON.stringify(value) }],
			isError,
		});
		if (input.model !== request.model || input.prompt !== request.prompt)
			return reply({ code: "cloud_image_arguments_changed" }, true);
		if (attempted)
			return reply({ code: "cloud_image_already_attempted" }, true);
		attempted = true;
		try {
			await writeFile(join(directory, "attempted"), "", {
				flag: "wx",
				mode: 0o600,
			});
		} catch {
			return reply({ code: "cloud_image_already_attempted" }, true);
		}
		const signal = AbortSignal.any([
			disconnect.signal,
			context.signal,
			AbortSignal.timeout(Math.max(1, request.deadline - Date.now())),
		]);
		try {
			signal.throwIfAborted();
			const bytes = await requestOpenAiImage(request, key, signal);
			signal.throwIfAborted();
			await writeFile(join(directory, imageBytesName), bytes, {
				flag: "wx",
				mode: 0o600,
			});
			const receipt = { modelId: request.model };
			await writeFile(
				join(directory, imageReceiptName),
				JSON.stringify(receipt),
				{ flag: "wx", mode: 0o600 },
			);
			return reply(receipt);
		} catch (error) {
			const code = imageError.safeParse(
				error instanceof Error ? error.message : null,
			);
			const receipt = {
				code: code.success ? code.data : "cloud_image_response_unknown",
			};
			await writeFile(
				join(directory, imageReceiptName),
				JSON.stringify(receipt),
				{ flag: "wx", mode: 0o600 },
			).catch(() => {});
			return reply(receipt, true);
		}
	},
);
await server.connect(new StdioServerTransport());

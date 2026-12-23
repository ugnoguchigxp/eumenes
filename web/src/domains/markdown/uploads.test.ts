import { expect, test, vi } from "bun:test";
import { markdownUploads } from "./uploads";
import type { EumenesClient } from "../../../../client";
function fixture(conversationId: string | undefined = "main") {
	const client = {
		uploadScratchFile: vi.fn(async () => ({
			uri: "eumenes://scratch/cache-id",
		})),
		markdownStage: vi.fn(async () => ({ id: "stage" })),
	};
	return {
		client,
		upload: markdownUploads(client as unknown as EumenesClient, conversationId),
	};
}
test("automatic cache uses the existing SSD upload and the same request id without staging or Docling calls", async () => {
	const h = fixture(),
		file = new File(['{"markdown":"原文\\r\\n"}'], "一時文書.json", {
			type: "application/json",
		}),
		requestId = crypto.randomUUID();
	expect(
		await h.upload("markdown-workspace", file, {
			purpose: "markdown-cache",
			requestId,
		}),
	).toMatchObject({ status: "accepted", value: "eumenes://scratch/cache-id" });
	expect(h.client.uploadScratchFile).toHaveBeenCalledWith(
		"main",
		requestId,
		file,
	);
	expect(h.client.markdownStage).not.toHaveBeenCalled();
});
test("a cache failure is rejected without another storage destination or automatic resend", async () => {
	const h = fixture();
	h.client.uploadScratchFile.mockRejectedValueOnce(
		new Error("scratch_capacity"),
	);
	expect(
		await h.upload("markdown-workspace", new File(["{}"], "文書.json"), {
			purpose: "markdown-cache",
			requestId: crypto.randomUUID(),
		}),
	).toMatchObject({ status: "rejected" });
	expect(h.client.uploadScratchFile).toHaveBeenCalledTimes(1);
	expect(h.client.markdownStage).not.toHaveBeenCalled();
});
test("an invalid cache request never writes", async () => {
	const h = fixture();
	expect(
		await h.upload("markdown-workspace", new File(["{}"], "文書.json"), {
			purpose: "markdown-cache",
			requestId: "invalid",
		}),
	).toMatchObject({ status: "rejected" });
	expect(h.client.uploadScratchFile).not.toHaveBeenCalled();
});
test("management requests are staged intact and only their handle is returned to the Artifact event", async () => {
	const h = fixture(),
		stage = vi.fn(async () => ({ id: crypto.randomUUID() }));
	Object.assign(h.client, { markdownStageManagement: stage });
	const upload = markdownUploads(h.client as unknown as EumenesClient, "main"),
		input = {
			requestId: crypto.randomUUID(),
			command: {
				op: "batch",
				items: [
					{
						kind: "folder",
						id: "source",
						path: "😀".repeat(508) + "0000",
						newId: "fixed-copy",
					},
				],
			},
		};
	const receipt = await upload(
		"markdown-workspace",
		new File([JSON.stringify(input)], "operation.json", {
			type: "application/json",
		}),
		{ purpose: "markdown-management" },
	);
	expect(receipt.status).toBe("accepted");
	expect(stage).toHaveBeenCalledWith(input);
	expect(h.client.uploadScratchFile).not.toHaveBeenCalled();
	expect(h.client.markdownStage).not.toHaveBeenCalled();
});

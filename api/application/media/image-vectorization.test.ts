import { expect, test } from "bun:test";
import sharp from "sharp";
import { createImageVectorization } from "../../domains/image-vectorization";
import { conversionWorkspace } from "../../domains/image-vectorization/contracts";
import type { ImageVectorizationClient } from "../../domains/larm";
import {
	providerPath,
	svgFixture,
	vectorizationFixture,
} from "../../domains/larm/test/image-vectorization.fixture";
import type { ToolchainActionEventV1 } from "../../domains/tool-runtime";
import { waitFor } from "../../infrastructure/wait-for";
import { assignmentFixture } from "../toolchain/assignment.fixture";
import { harness } from "../toolchain/toolchain.fixture";
import type { HarnessOptions } from "../toolchain/toolchain-harness-options.fixture";

const ref = `eumenes://scratch/${crypto.randomUUID()}`;
const source = { name: "確認用.png", ref };
const registration =
	"/api/toolchain-artifacts/artifact%3Aimage-vectorization.workspace%401";
const route = "/api/image-vectorizations";
const raster = await sharp({
	create: { width: 32, height: 32, channels: 3, background: "#294f8d" },
})
	.png()
	.toBuffer();
const service =
	(
		port: ImageVectorizationClient,
	): NonNullable<HarnessOptions["imageVectorization"]> =>
	(store, queue, authorize) =>
		createImageVectorization({
			store,
			queue,
			authorize,
			port: () => port,
			inputs: {
				attachments: (scope) => (scope === "other" ? [] : [source]),
				describe: (_db, scope, id) =>
					scope !== "other" && id === ref ? source : null,
				load: async () => ({ bytes: raster, mime: "image/png" }),
			},
		});

test("the bound sub-agent receives an authorized reference and reports the completed SVG resource", async () => {
	const larm = vectorizationFixture();
	const a = await assignmentFixture({
		resources: true,
		imageVectorization: service(larm.port),
		command: () =>
			JSON.stringify({
				action: "invoke",
				tool: "image.vectorize",
				arguments: { imageRef: ref },
			}),
	});
	try {
		const list = await a.h.request("/api/toolchain-artifacts");
		expect(list.status).toBe(200);
		expect(JSON.stringify(await list.json())).toContain(
			"artifact:image-vectorization.workspace@1",
		);
		expect(larm.calls).toHaveLength(0);
		const { result } = await a.assign(
			"添付画像をSVGに変換してください",
			"image.vectorize",
		);
		expect(result).toMatchObject({ status: "accepted" });
		await a.settled();
		expect({
			status: a.executions()[0]?.status,
			result: a.executions()[0]?.result,
			commandCalls: a.h.commandContexts.length,
			connectionCalls: larm.calls.map(({ method, path }) => ({ method, path })),
		}).toMatchObject({ status: "completed" });
		expect(a.reported()).toContain("SVGを保存しました");
		expect(a.reported()).toContain("eumenes://image.svg/");
		expect(a.h.commandContexts[0]).toContain(ref);
		expect(a.h.commandContexts[0]).not.toContain("base64");
		expect(a.h.commandContexts[0]).not.toContain("fixture-provider");
		const response = await a.h.request(
			`${route}?conversationId=${a.conversationId}`,
		);
		const snapshot = conversionWorkspace.parse(await response.json());
		expect(snapshot.jobs).toHaveLength(1);
		const job = snapshot.jobs[0]!;
		expect(job).toMatchObject({
			state: "completed",
			source,
			artifact: {
				name: "確認用.svg",
				metadata: { image: { width: 32, height: 32 } },
			},
		});
		const file = await a.h.request(
			`${route}/${job.id}/svg?conversationId=${a.conversationId}`,
		);
		expect(file.status).toBe(200);
		expect(file.headers.get("Content-Type")).toBe(
			"image/svg+xml; charset=utf-8",
		);
		expect(file.headers.get("Content-Disposition")).toStartWith("attachment;");
		expect(file.headers.get("Content-Security-Policy")).toContain("sandbox");
		expect(await file.text()).toBe(svgFixture);
		expect(
			(await a.h.request(`${route}/${job.id}/svg?conversationId=other`)).status,
		).toBe(404);
		expect(
			(
				await a.h.request(
					`/api/resources/resolve?uri=${encodeURIComponent(`eumenes://image.svg/${job.id}`)}`,
				)
			).status,
		).toBe(200);
		expect(
			larm.calls.filter((call) => call.path === providerPath),
		).toHaveLength(1);
		expect(larm.calls.filter((call) => call.method === "DELETE")).toHaveLength(
			1,
		);
	} finally {
		await a.close();
	}
}, 20_000);

test("Artifact accepts a conversion once, refuses overlap and cancels through release", async () => {
	const started = Promise.withResolvers<void>();
	const releasing = Promise.withResolvers<void>();
	const freed = Promise.withResolvers<void>();
	const larm = vectorizationFixture({
		infer: async (signal) => {
			started.resolve();
			await new Promise<void>((resolve) => {
				if (signal.aborted) resolve();
				else signal.addEventListener("abort", () => resolve(), { once: true });
			});
			// A late response still cannot become a saved artifact.
			return Response.json({});
		},
		release: async (signal) => {
			expect(signal.aborted).toBe(false);
			releasing.resolve();
			await freed.promise;
		},
	});
	const h = await harness({ imageVectorization: service(larm.port) });
	const jobs = async () =>
		conversionWorkspace.parse(await (await h.request(route)).json());
	try {
		expect(await jobs()).toMatchObject({ availability: "available", jobs: [] });
		expect(larm.calls.map((call) => call.method)).toEqual(["GET"]);
		const { scopeRef } = await (await h.request(registration)).json();
		const event = (
			actionId: string,
			input: unknown,
			conversationId?: string,
		): ToolchainActionEventV1 => ({
			version: 1,
			eventId: crypto.randomUUID(),
			eventCreatedAt: new Date().toISOString(),
			eventExpiresAt: new Date(Date.now() + 60_000).toISOString(),
			artifactId: "svg-workspace",
			artifactRevisionId: "artifact:image-vectorization.workspace@1",
			scopeRef,
			source: "vectorization",
			sourceRevision: 0,
			actionId,
			input,
			conversationId,
		});
		const act = async (e: ToolchainActionEventV1) =>
			(await h.request("/api/toolchain-actions", e)).json();
		expect(
			await act(event("convert", { imageRef: ref }, "other")),
		).toMatchObject({ errorCode: "vectorization_image_unavailable" });
		const request = event("convert", { imageRef: ref });
		const accepted = await act(request);
		expect(accepted).toMatchObject({
			status: "accepted",
			result: { receipt: { action: "convert" } },
		});
		expect(await act(request)).toEqual(accepted);
		await started.promise;
		const pending = await jobs();
		expect(pending).toMatchObject({
			busy: true,
			jobs: [{ state: "converting", artifact: null }],
		});
		const { id } = pending.jobs[0]!;
		expect(await act(event("convert", { imageRef: ref }))).toMatchObject({
			status: "rejected",
			errorCode: "vectorization_busy",
		});
		expect(await act(event("cancel", { jobId: id }))).toMatchObject({
			status: "accepted",
		});
		await releasing.promise;
		expect(await jobs()).toMatchObject({
			busy: true,
			jobs: [{ state: "cancelling" }],
		});
		freed.resolve();
		await waitFor(async () => (await jobs()).jobs[0]?.state === "cancelled");
		expect((await h.request(`${route}/${id}/svg`)).status).toBe(404);
		expect(
			larm.calls.filter((call) => call.path === providerPath),
		).toHaveLength(1);
		expect(larm.calls.filter((call) => call.method === "DELETE")).toHaveLength(
			1,
		);
	} finally {
		freed.resolve();
		await h.close();
	}
}, 15_000);

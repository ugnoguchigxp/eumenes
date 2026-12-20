import { expect, test } from "bun:test";
import sharp from "sharp";
import { createTransport, type Transport } from "../../../client/transport";
import { toolchainActionsClient } from "../../../client/toolchain-actions";
import { conversationClient } from "../../../client/conversation";
import { imageLarmFixture } from "../../domains/larm/test/chat-input.fixture";
import { CONVERSATION_WINDOW_TOKENS } from "./conversation-script.fixture";
import { harness } from "./toolchain.fixture";

test("a validated initial view accompanies only the first conversation call; no arbitrary caption or stale version", async () => {
	const f = imageLarmFixture({ webp: true });
	const h = await harness({
		projects: true,
		model: { ...f.p, llmContextWindow: () => CONVERSATION_WINDOW_TOKENS },
	});
	try {
		const capture = {
			artifactRevisionId: "artifact:othello.board@2",
			variantId: "standard",
			capturedAt: new Date().toISOString(),
			contentRevision: 12,
			settingsRevision: h.settings.get().revision,
		};
		const file = new File(
			[
				await sharp({
					create: { width: 128, height: 96, channels: 3, background: "green" },
				})
					.webp()
					.toBuffer(),
			],
			"panel.webp",
			{ type: "image/webp" },
		);
		const headers = {
			Authorization: "Bearer fixture-token-for-toolchain-browser",
		};
		const upload = (value: unknown) => {
			const body = new FormData();
			body.set("file", file);
			body.set("capture", JSON.stringify(value));
			return h.app.request(
				`/api/conversations/main/attachments?requestId=${crypto.randomUUID()}`,
				{ method: "POST", headers, body },
			);
		};
		expect((await upload({ ...capture, title: "偽の題名" })).status).toBe(400);
		expect(
			(await upload({ ...capture, variantId: "unpublished" })).status,
		).toBe(409);
		expect(
			(
				await upload({
					...capture,
					settingsRevision: capture.settingsRevision + 1,
				})
			).status,
		).toBe(409);
		expect(
			(
				await upload({
					...capture,
					artifactRevisionId: "artifact:othello.board@999",
				})
			).status,
		).toBe(409);
		const transport: Transport = {
			...createTransport("http://127.0.0.1/"),
			call: async (path, options) =>
				h.app.request(path, { ...options, headers }),
		};
		const client = conversationClient(transport);
		// Exercise the actual launcher catalog and every published view without a list of authorized adapters.
		const catalog = toolchainActionsClient(transport);
		const entries = await catalog.toolchainArtifacts();
		expect(entries.length).toBeGreaterThan(3);
		const privateScreens = new Set<string>();
		for (const { artifactRevisionId, automaticCapture } of entries) {
			const { artifact } = await catalog.toolchainArtifact(artifactRevisionId);
			for (const { id: variantId } of artifact.variants) {
				if (
					artifact.id === "projects.workspace" ||
					artifact.id === "projects.document"
				) {
					privateScreens.add(artifact.id);
					expect(automaticCapture).toBe(false);
					expect(
						(await upload({ ...capture, artifactRevisionId, variantId }))
							.status,
					).toBe(409);
					continue;
				}
				expect(automaticCapture).toBeUndefined();
				const saved = await client.uploadAttachment(
					"main",
					crypto.randomUUID(),
					file,
					{
						artifactRevisionId,
						variantId,
						capturedAt: capture.capturedAt,
						settingsRevision: capture.settingsRevision,
					},
				);
				expect(saved.annotation).toMatchObject({
					source: "artifact.first-message",
					data: { artifactRevisionId, variantId, title: artifact.title },
				});
			}
		}
		expect([...privateScreens].sort()).toEqual([
			"projects.document",
			"projects.workspace",
		]);
		for (const panelKind of ["openui", "markdown"] as const) {
			const observed = {
				panelKind,
				capturedAt: capture.capturedAt,
				settingsRevision: capture.settingsRevision,
			};
			const local = await client.uploadAttachment(
				"main",
				crypto.randomUUID(),
				file,
				observed,
			);
			expect(local.annotation).toMatchObject({
				source: "artifact.first-message",
				data: {
					...observed,
					width: 128,
					height: 96,
					title: panelKind === "openui" ? "OpenUI" : "Markdown",
				},
			});
			expect(local.annotation?.data).not.toHaveProperty("artifactRevisionId");
			expect((await upload({ ...observed, title: "任意の注釈" })).status).toBe(
				400,
			);
			expect((await upload({ ...capture, panelKind })).status).toBe(400);
			expect(
				(
					await upload({
						...observed,
						settingsRevision: capture.settingsRevision + 1,
					})
				).status,
			).toBe(409);
		}
		const id = crypto.randomUUID();
		const saved = await client.uploadAttachment("main", id, file, capture);
		expect(saved.annotation).toMatchObject({
			source: "artifact.first-message",
			data: {
				...capture,
				width: 128,
				height: 96,
				title: "オセロ",
				description: expect.stringContaining("オセロ"),
			},
		});
		expect(await client.uploadAttachment("main", id, file, capture)).toEqual(
			saved,
		);
		expect(f.requests).toHaveLength(0);
		for (const first of [true, false]) {
			const result = await h.request("/api/runs", {
				requestId: crypto.randomUUID(),
				conversationId: "main",
				text: first ? "最初の画面は？" : "続けて質問",
				attachmentIds: first ? [id] : [],
			});
			expect(result.status).toBe(202);
			const run = await result.json();
			const terminal = await h.dialogue.waitForTerminal(run.id, {
				timeoutMs: 10000,
			});
			expect(terminal?.status).toBe("completed");
		}
		const calls = f.requests.filter((r) => r.operation === "generate");
		const data = h.conversation.attachmentContent("main", id);
		expect(
			calls.map((c) => c.body.match(/data:image\/webp;base64,/g)?.length ?? 0),
		).toEqual([1, 0]);
		expect(calls[0]!.body).toContain(
			"data:image/webp;base64," + Buffer.from(data.bytes).toString("base64"),
		);
		expect(calls[0]!.body).toContain("artifact.first-message");
		expect(calls[0]!.body).toContain("最初の画面は？");
	} finally {
		await h.close();
		await f.p.close();
	}
}, 30000);

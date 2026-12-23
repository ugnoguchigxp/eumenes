import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitFor } from "../../infrastructure/wait-for";
import { fixture } from "./consultation.fixture";

test("the ordinary work intake sees the bound images without a separate project classification", async () => {
	const dir = mkdtempSync(join(tmpdir(), "image-intake-"));
	const f = await fixture(dir, {
		conversationEntry: true,
		openingIntent: async () => {
			throw Error("unbound_image_intake");
		},
	});
	try {
		const imageId = crypto.randomUUID();
		const input = {
			conversationId: "main",
			requestId: crypto.randomUUID(),
			viewing: { screen: null },
			text: "画像の色を教えて",
		};
		const preflight = await f.request(
			"/api/projects/attachments/preflight",
			"POST",
			{ ...input, imagesOnly: true },
		);
		expect(await preflight.json()).toEqual({ allowed: true });
		const request = { ...input, attachmentIds: [imageId] };
		const seen: string[][] = [];
		const run = await f.host.submit(request, (sent, ...hooks) => {
			seen.push(sent.attachmentIds ?? []);
			return f.service.submit(sent, ...hooks);
		});
		expect(run.projectIntake).toBeUndefined();
		expect(seen).toEqual([[imageId]]);
		expect(f.routeCalls()).toBe(0);
		expect(
			(await f.request("/api/runs", "POST", { ...request, imagesOnly: true }))
				.ok,
		).toBeFalse();
		const privateCheck = await f.request(
			"/api/projects/attachments/preflight",
			"POST",
			{
				...input,
				requestId: crypto.randomUUID(),
				viewing: { screen: f.screen },
				imagesOnly: true,
			},
		);
		expect(await privateCheck.json()).toEqual({ allowed: false });
		expect(f.routeCalls()).toBe(1);
	} finally {
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a second ordinary intake sees the accepted first message and cannot overtake it", async () => {
	const dir = mkdtempSync(join(tmpdir(), "ordered-intake-"));
	const hold = Promise.withResolvers<void>();
	const first = crypto.randomUUID();
	const second = crypto.randomUUID();
	const starts: string[] = [];
	const snapshots: string[][] = [];
	const f = await fixture(dir, {
		conversationEntry: true,
		async openingIntent(input) {
			starts.push(input.requestId);
			snapshots.push(f.conversation.get("main").messages.map((m) => m.text));
			if (input.requestId === first) await hold.promise;
			return { project: false, adopt() {}, discard() {} };
		},
	});
	try {
		const one = f.post("先の発言", first, { screen: null });
		await waitFor(() => starts.length === 1);
		const two = f.post("続き", second, { screen: null });
		await waitFor(() => !!f.host.intake(second));
		expect(starts).toEqual([first]);
		hold.resolve();
		expect((await Promise.all([one, two])).map((r) => r.status)).toEqual([
			202, 202,
		]);
		expect(starts).toEqual([first, second]);
		expect(snapshots).toEqual([[], ["先の発言"]]);
		expect(f.conversation.get("main").messages.map((m) => m.text)).toEqual([
			"先の発言",
			"続き",
		]);
	} finally {
		hold.resolve();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

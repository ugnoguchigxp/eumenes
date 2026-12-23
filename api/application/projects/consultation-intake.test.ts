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

test("a picture without a caption waits for earlier ordinary intake and precedes the next one", async () => {
	const dir = mkdtempSync(join(tmpdir(), "picture-order-"));
	const hold = Promise.withResolvers<void>();
	const started = Promise.withResolvers<void>();
	const first = crypto.randomUUID();
	const photo = crypto.randomUUID();
	const last = crypto.randomUUID();
	const starts: string[] = [];
	const f = await fixture(dir, {
		conversationEntry: true,
		async openingIntent(input) {
			starts.push(input.requestId);
			if (input.requestId === first) {
				started.resolve();
				await hold.promise;
			}
			return { project: false, adopt() {}, discard() {} };
		},
	});
	try {
		const submissions: string[] = [];
		function submit(requestId: string, text: string) {
			return f.host.submit(
				{
					conversationId: "main",
					requestId,
					text,
					viewing: { screen: null },
					...(requestId === photo && { attachmentIds: [crypto.randomUUID()] }),
				},
				(input, ...hooks) => {
					submissions.push(input.requestId);
					return f.service.submit(input, ...hooks);
				},
			);
		}
		const one = submit(first, "先の発言");
		await started.promise;
		const image = submit(photo, "");
		const following = submit(last, "続き");
		hold.resolve();
		await Promise.all([one, image, following]);
		expect(submissions).toEqual([first, photo, last]);
		expect(starts).toEqual([first, last]);
		expect(f.routeCalls()).toBe(0);
	} finally {
		hold.resolve();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

for (const delayed of [false, true])
	test(`a refused preflight supersedes an older permission for the same request: delayed=${delayed}`, async () => {
		const dir = mkdtempSync(join(tmpdir(), "attachment-recheck-"));
		const hold = Promise.withResolvers<void>();
		let checks = 0;
		const f = await fixture(dir, {
			async route() {
				if (++checks === 1) {
					if (delayed) await hold.promise;
					return { destination: { kind: "ordinary" } };
				}
				return { destination: { kind: "new" } };
			},
		});
		try {
			const input = {
				requestId: crypto.randomUUID(),
				conversationId: "main",
				text: "画像を確認",
				viewing: { screen: f.screen },
			};
			const older = f.host.preflight(input);
			await waitFor(() => checks === 1);
			if (!delayed) expect(await older).toBeTrue();
			expect(await f.host.preflight(input)).toBeFalse();
			hold.resolve();
			if (delayed) expect(await older).toBeFalse();
			await expect(
				f.host.submit(
					{ ...input, attachmentIds: [crypto.randomUUID()] },
					f.service.submit,
				),
			).rejects.toThrow("project_attachment_unavailable");
			expect(f.conversation.get("main").messages).toHaveLength(0);
		} finally {
			hold.resolve();
			await f.close();
			rmSync(dir, { recursive: true, force: true });
		}
	});

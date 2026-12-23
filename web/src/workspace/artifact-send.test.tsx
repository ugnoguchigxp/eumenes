import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "bun:test";
import type { EumenesClient } from "../../../client";
import { canSendChat } from "./chat-send";
import type { PendingCapture } from "./useArtifactCapture";
import { useChatAttachments } from "./useChatAttachments";

const settings = vi.hoisted(() => ({ revision: 1 }));
vi.mock("../domains/settings", () => ({
	useSettings: () => ({ data: settings }),
}));
vi.mock("../media/use-image-library", () => ({
	useImageLibrary: () => ({}),
	libraryPickerItems: () => [],
	imageContentUrl: (id: string) => id,
}));
afterEach(() => {
	cleanup();
	settings.revision = 1;
});
function capture(key = "a"): PendingCapture {
	return {
		key,
		pending: false,
		finish: vi.fn(),

		item: {
			id: key,
			name: key,
			take: vi.fn(async () => ({
				file: new File(["fixture"], "first.webp", { type: "image/webp" }),
				observed: {
					artifactRevisionId: "artifact:fixture@1",
					variantId: "standard",
					capturedAt: new Date().toISOString(),
				},
			})),
		},
	};
}
function setup(initial: PendingCapture, source = "codex-sdk") {
	const client = {
		imageInput: vi.fn(async () => ({
			revision: settings.revision,
			primary: { source, status: "supported" },
		})),
		uploadAttachment: vi.fn(async (_id: string, id: string) => ({ id })),
		attachLibraryImage: vi.fn(async (_id: string, id: string) => ({ id })),
	};
	const view = renderHook(
		(shot: PendingCapture) =>
			useChatAttachments(client as unknown as EumenesClient, "main", shot),
		{ initialProps: initial },
	);
	const ready = () =>
		waitFor(() => expect(view.result.current.preparing).toBe(false));
	return { ...view, client, ready };
}
test("a voice commit and typed send share one reservation; a failed acceptance keeps the original last image", async () => {
	const shot = capture();
	const { result, client, ready } = setup(shot);
	await ready();
	expect(canSendChat("", result.current, false, false)).toBe(false);
	expect(client.uploadAttachment).not.toHaveBeenCalled();
	expect(shot.item!.take).not.toHaveBeenCalled();
	act(() => result.current.addLibrary([{ id: "saved", title: "手元の画像" }]));
	await ready();
	const ids = [result.current.items[0]!.id, "a"];
	const accept = vi.fn(async (_ids: string[]) => ({ runId: null }));
	await act(async () => {
		await Promise.all([
			result.current.sendImages(accept),
			result.current.sendImages(accept),
		]);
	});
	expect(accept).toHaveBeenCalledExactlyOnceWith(ids);
	expect(shot.finish).not.toHaveBeenCalled();
	await act(async () => {
		await result.current.sendImages(async (attached) => {
			expect(attached).toEqual(ids);
			return { runId: "run" };
		});
	});
	expect(shot.finish).toHaveBeenCalledOnce();
	expect(client.uploadAttachment).toHaveBeenCalledOnce();
	expect(client.attachLibraryImage).toHaveBeenCalledOnce();
});
test("a cancelled voice turn and a changed draft cannot lend old pixels to a later send", async () => {
	const shot = capture();
	const { result, client, ready } = setup(shot);
	await ready();
	await act(async () => {
		await result.current.voiceDraft.sendImages!(async () => undefined);
	});
	expect(shot.finish).not.toHaveBeenCalled();
	const draft = { text: "いま", dictated: false };
	const missing = async () => {
		throw new TypeError("api_connection_failed");
	};
	await act(async () => {
		await expect(
			result.current.sendImages(missing, undefined, draft),
		).rejects.toThrow("api_connection_failed");
		await expect(
			result.current.sendImages(missing, undefined, draft),
		).rejects.toThrow("api_connection_failed");
	});
	expect(shot.item!.take).toHaveBeenCalledTimes(2);
	await act(async () => {
		await result.current.sendImages(
			async () => ({ runId: "sent" }),
			undefined,
			{ ...draft, text: "今の盤面" },
		);
	});
	expect(shot.item!.take).toHaveBeenCalledTimes(3);
	expect(
		new Set(client.uploadAttachment.mock.calls.map(([, id]) => id)).size,
	).toBe(3);
	expect(shot.finish).toHaveBeenCalledOnce();
});
test("a send while loading waits for its own slot, and changing tabs cancels it", async () => {
	const pending = { ...capture(), pending: true, item: undefined };
	const { result, rerender, client } = setup(pending);
	const commit = vi.fn(async (_ids: string[]) => ({ runId: "run" }));
	let send: Promise<unknown>;
	act(() => {
		send = result.current.sendImages(commit);
	});
	expect(commit).not.toHaveBeenCalled();
	const shot = capture();
	rerender(shot);
	await act(async () => {
		await send;
	});
	expect(commit).toHaveBeenCalledExactlyOnceWith(["a"]);
	expect(shot.finish).toHaveBeenCalledOnce();
	rerender({ ...pending, key: "other" });
	act(() => {
		send = result.current.sendImages(commit);
	});
	rerender(capture("b"));
	await act(async () => {
		await send;
	});
	expect(commit).toHaveBeenCalledOnce();
	expect(client.uploadAttachment).toHaveBeenCalledOnce();
});
test("a stalled panel leaves a visible error and never commits without the first image", async () => {
	const pending = { ...capture(), pending: true, item: undefined };
	const { result, client } = setup(pending);
	const commit = vi.fn(async () => ({ runId: "run" }));
	const timer = new AbortController();
	const timeout = vi
		.spyOn(AbortSignal, "timeout")
		.mockReturnValue(timer.signal);
	try {
		await act(async () => {
			const send = result.current.sendImages(commit);
			timer.abort();
			await expect(send).rejects.toThrow("artifact_capture_unavailable");
		});
		expect(result.current.error).toContain("撮影");
		expect(result.current.busy).toBe(false);
		expect(commit).not.toHaveBeenCalled();
		expect(client.uploadAttachment).not.toHaveBeenCalled();
		expect(pending.finish).not.toHaveBeenCalled();
	} finally {
		timeout.mockRestore();
	}
});
test("unknown WebP support and a full draft never silently submit text", async () => {
	const shot = capture();
	const { result, ready, client, rerender } = setup(shot, "larm");
	await ready();
	expect(result.current.error).toContain("WebP");
	expect(canSendChat("本文", result.current, false, false)).toBe(false);
	expect(client.uploadAttachment).not.toHaveBeenCalled();
	expect(shot.item!.take).not.toHaveBeenCalled();

	rerender({ ...shot, item: undefined });
	act(() =>
		result.current.addLibrary(
			Array.from({ length: 8 }, (_, i) => ({
				id: String(i),
				title: String(i),
			})),
		),
	);
	rerender(shot);
	await ready();
	expect(result.current.error).toContain("8枚");
	expect(canSendChat("本文", result.current, false, false)).toBe(false);
	act(() => result.current.skipCapture!());
	expect(shot.finish).toHaveBeenCalledOnce();
});
test("a new route requires a new confirmation, and stale uploads cannot commit on another tab", async () => {
	const shot = capture();
	const { result, ready, client, rerender } = setup(shot);
	await ready();
	settings.revision++;
	rerender(shot);
	await ready();
	expect(canSendChat("本文", result.current, false, false)).toBe(false);
	act(() => result.current.confirmRoute!());
	expect(canSendChat("本文", result.current, false, false)).toBe(true);
	const uploaded = Promise.withResolvers<{ id: string }>();
	client.uploadAttachment.mockImplementation(() => uploaded.promise);
	const commit = vi.fn(async () => ({ runId: "run" }));
	let send: Promise<unknown>;
	await act(async () => {
		send = result.current.sendImages(commit);
	});
	expect(client.uploadAttachment).toHaveBeenCalledOnce();
	rerender(capture("b"));
	await act(async () => {
		uploaded.resolve({ id: "a" });
		await send;
	});
	expect(commit).not.toHaveBeenCalled();
	expect(shot.finish).not.toHaveBeenCalled();
});

test("capture reads the current panel only at the end of preparing the user's files; a failed shot preserves the draft", async () => {
	const shot = capture();
	const { result, client, ready } = setup(shot);
	await ready();
	const commit = vi.fn(async () => ({ runId: "accepted" }));
	const gate = Promise.withResolvers<void>();
	let send: Promise<unknown>;
	vi.mocked(shot.item!.take).mockRejectedValueOnce(
		new Error("artifact_capture_unavailable"),
	);
	await act(async () => {
		send = result.current.sendImages(commit, () => gate.promise);
	});
	expect(shot.item!.take).not.toHaveBeenCalled();
	await act(async () => {
		gate.resolve();
		await expect(send).rejects.toThrow("artifact_capture_unavailable");
	});
	expect(commit).not.toHaveBeenCalled();
	expect(client.uploadAttachment).not.toHaveBeenCalled();
	expect(result.current.error).toContain("撮影");
	expect(shot.finish).not.toHaveBeenCalled();
	await act(async () => {
		await result.current.sendImages(commit);
	});
	expect(commit).toHaveBeenCalledOnce();
	expect(shot.finish).toHaveBeenCalledOnce();
});

for (const interrupted of [false, true]) {
	test(
		"a capture completed during voice preflight is observed before upload, interrupted=" +
			interrupted,
		async () => {
			const shot = capture();
			const { result, rerender, client } = setup({
				...shot,
				pending: true,
				item: undefined,
			});
			const check = Promise.withResolvers<{ allowed: boolean }>();
			const preflightAttachment = vi.fn(() => check.promise);
			Object.assign(client, { preflightAttachment });
			let current = true;
			let send: Promise<unknown>;
			const commit = vi.fn(async (_ids: string[]) => ({ runId: "run" }));
			act(() => {
				send = result.current.voiceDraft.sendImages!(
					commit,
					undefined,
					undefined,
					async () => ({
						requestId: "id",
						text: "何色ですか",
						imagesOnly: true,
					}),
					() => current,
				);
			});
			await waitFor(() => expect(preflightAttachment).toHaveBeenCalledOnce());
			rerender(shot);
			current = !interrupted;
			await act(async () => {
				check.resolve({ allowed: true });
				await send;
			});
			expect(client.uploadAttachment).toHaveBeenCalledTimes(
				interrupted ? 0 : 1,
			);
			expect(shot.finish).toHaveBeenCalledTimes(interrupted ? 0 : 1);
			if (interrupted) expect(commit).not.toHaveBeenCalled();
			else expect(commit).toHaveBeenCalledExactlyOnceWith(["a"]);
		},
	);
}

test("editing the transcript while the panel is being captured prevents upload", async () => {
	const shot = capture();
	let current = true;
	const take = shot.item!.take;
	shot.item!.take = async (signal) => {
		const item = await take(signal);
		current = false;
		return item;
	};
	const { client, ready, result } = setup(shot);
	await ready();
	const commit = vi.fn(async () => ({ runId: "late" }));
	await act(async () => {
		await result.current.voiceDraft.sendImages!(
			commit,
			undefined,
			undefined,
			undefined,
			() => current,
		);
	});
	expect(client.uploadAttachment).not.toHaveBeenCalled();
	expect(commit).not.toHaveBeenCalled();
	expect(shot.finish).not.toHaveBeenCalled();
});

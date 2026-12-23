import type { RefObject } from "react";
import type { EumenesClient } from "../../../client";
import { ApiError } from "../../../client/transport";
import { attachmentLimits } from "../../../api/domains/conversation/contracts";
import { describeError } from "../errorMessages";
import type { CaptureIntent } from "./useArtifactCapture";
import { acceptsWebp, type useAttachmentRoute } from "./useAttachmentRoute";
import type { ArtifactTab } from "../domains/artifact";
import { capturePanel } from "../domains/artifact/capture";
import { readScreenState } from "../domains/toolchain-artifacts/screen-observation";

/** Wait for the common host and its lazy content, regardless of the adapter or panel kind. */
export async function captureBeforeSend(
	tab: ArtifactTab,
	panel: RefObject<HTMLElement | null>,
	signal: AbortSignal,
) {
	for (;;) {
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => resolve()),
		);
		signal.throwIfAborted();
		const body = panel.current?.querySelector<HTMLElement>(
			`[data-artifact-opening="${tab.openingId}"]:not([hidden])`,
		);
		if (
			!body?.isConnected ||
			!body.childElementCount ||
			body.querySelector(".aui-composition-loading")
		)
			continue;
		const state =
			tab.kind === "toolchain"
				? readScreenState(tab.id, tab.artifactRevisionId)
				: undefined;
		if (tab.kind === "toolchain" && (!state || state.phase === "loading"))
			continue;
		if (state && !state.variantId)
			throw new Error("artifact_capture_unavailable");
		if (document.fonts.status === "loading") continue;
		const capturedAt = new Date().toISOString();
		const observed =
			tab.kind === "toolchain"
				? {
						artifactRevisionId: tab.artifactRevisionId,
						variantId: state!.variantId!,
						contentRevision: state!.contentRevision,
						capturedAt,
					}
				: { panelKind: tab.kind, capturedAt };
		const blob = await capturePanel(body, signal);
		return {
			file: new File([blob], tab.title + "・送信時.webp", { type: blob.type }),
			observed,
		};
	}
}

/** Finish the other uploads before taking a fresh picture. A lost receipt can reuse the uploaded image. */
export async function withCapture<T>(
	client: EumenesClient,
	conversationId: string,
	route: ReturnType<typeof useAttachmentRoute>,
	item: CaptureIntent,
	session: AbortSignal,
	prepare: (status: NonNullable<typeof route.capability>) => Promise<string[]>,
	commit: (ids: string[]) => Promise<T | undefined>,
	draft?: object,
	stillCurrent: () => boolean = () => true,
) {
	const status = await route.result.current;
	if (session.aborted) return;
	const preview = route.previews.get(item);
	if (!status || !acceptsWebp(status) || preview?.revision !== status.revision)
		throw new Error("artifact_capture_unavailable");
	const ids = await prepare(status);
	if (session.aborted || !stillCurrent()) return;
	const reset = () => {
		preview.id = crypto.randomUUID();
		preview.retry = undefined;
	};
	if (
		preview.retry &&
		(preview.retry.draft !== draft ||
			JSON.stringify(preview.retry.ids) !== JSON.stringify(ids))
	)
		reset();
	const signal = AbortSignal.any([session, AbortSignal.timeout(10000)]);
	try {
		if (ids.length >= attachmentLimits.maxImages)
			throw new Error("image_count_exceeded");
		if (!preview.retry) {
			const { file, observed } = await item.take(signal);
			signal.throwIfAborted();
			if (!stillCurrent()) return;
			await client.uploadAttachment(conversationId, preview.id, file, {
				...observed,
				settingsRevision: preview.revision,
			});
			if (session.aborted) {
				reset();
				return;
			}
			preview.retry = { draft, ids };
		}
	} catch (e) {
		reset();
		if (session.aborted) return;
		const error = signal.aborted
			? new Error("artifact_capture_unavailable")
			: e;
		route.setError(describeError(error));
		throw error;
	}
	try {
		const accepted = await commit([...ids, preview.id]);
		// A cancelled voice turn did not submit anything. Its image must never enter the next turn.
		if (accepted === undefined) reset();
		return accepted;
	} catch (error) {
		if (error instanceof ApiError) reset();
		throw error;
	}
}

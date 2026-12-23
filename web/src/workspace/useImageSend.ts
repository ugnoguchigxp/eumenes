import type { AttachmentPreflight } from "../../../api/domains/dialogue/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import type { EumenesClient } from "../../../client";
import { describeError } from "../errorMessages";
import type { PendingCapture } from "./useArtifactCapture";
import type { DraftImage } from "./useChatAttachments";
import type { useAttachmentRoute } from "./useAttachmentRoute";

/** Hold one reservation through preparation, capture, upload and acceptance for typed and spoken sends. */
export function useImageSend(
	client: EumenesClient,
	conversationId: string,
	manual: DraftImage[],
	capture: PendingCapture | undefined,
	revision: number | undefined,
	route: ReturnType<typeof useAttachmentRoute>,
	upload: (
		snapshot: DraftImage[],
		status?: typeof route.capability,
	) => Promise<string[]>,
	clear: (snapshot: DraftImage[]) => void,
) {
	const [sending, setSending] = useState(false);
	const reserved = useRef(false);
	const latestCapture = useRef(capture);
	const waiting = useRef<((value?: PendingCapture) => void) | null>(null);
	const session = useRef<AbortController | null>(null);
	useLayoutEffect(() => {
		const controller = new AbortController();
		session.current = controller;
		return () => {
			controller.abort();
			waiting.current?.();
			waiting.current = null;
		};
	}, [capture?.key, revision, conversationId, client]);
	useLayoutEffect(() => {
		latestCapture.current = capture;
		if (capture?.pending) return;
		waiting.current?.(capture);
		waiting.current = null;
	}, [capture]);

	async function sendImages<T extends { runId: string | null }>(
		commit: (ids: string[]) => Promise<T | undefined>,
		prepareFiles?: () => Promise<void>,
		draft?: object,
		preflight?: () => Promise<Omit<AttachmentPreflight, "conversationId">>,
		stillCurrent: () => boolean = () => true,
	) {
		if (reserved.current || !session.current) return;
		reserved.current = true;
		setSending(true);
		const signal = session.current.signal;
		try {
			if (preflight && client.preflightAttachment) {
				try {
					const body = await preflight();
					if (signal.aborted || !stillCurrent()) return;
					if (body.text) {
						const result = await client.preflightAttachment(
							{ ...body, conversationId },
							signal,
						);
						if (!result.allowed)
							throw new Error("project_attachment_unavailable");
					}
				} catch (error) {
					if (signal.aborted || !stillCurrent()) return;
					route.setError(describeError(error));
					throw error;
				}
			}
			if (signal.aborted || !stillCurrent()) return;
			// Capture may already have completed while the screen/preflight was pending.
			let ready = latestCapture.current;
			if (ready?.pending) {
				ready = await new Promise<PendingCapture | undefined>((resolve) => {
					waiting.current = resolve;
					AbortSignal.timeout(10000).addEventListener(
						"abort",
						() => resolve(undefined),
						{ once: true },
					);
				});
				waiting.current = null;
				if (signal.aborted || !stillCurrent()) return;
			}
			if ((capture?.pending || capture?.item) && !ready?.item) {
				route.setError(describeError("artifact_capture_unavailable"));
				throw new Error("artifact_capture_unavailable");
			}
			const prepare = async (status = route.capability) => {
				signal.throwIfAborted();
				if (!stillCurrent()) throw new Error("voice_input_stale");
				return (
					await Promise.all([upload(manual, status), prepareFiles?.()])
				)[0];
			};
			const submit = (ids: string[]) =>
				signal.aborted || !stillCurrent()
					? Promise.resolve(undefined)
					: commit(ids);
			const item = ready?.item;
			const accepted = item
				? await import("./capture-before-send").then(({ withCapture }) =>
						withCapture(
							client,
							conversationId,
							route,
							item,
							signal,
							prepare,
							submit,
							draft,
							stillCurrent,
						),
					)
				: await submit(await prepare());
			if (accepted?.runId) {
				clear(manual);
				if (item) ready?.finish();
			}
			return accepted;
		} finally {
			reserved.current = false;
			setSending(false);
		}
	}
	return { sending, sendImages };
}

import type { PublicSubmit } from "../../../api/domains/dialogue/contracts";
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
		if (capture?.pending) return;
		waiting.current?.(capture);
		waiting.current = null;
	}, [capture]);

	async function sendImages<T extends { runId: string | null }>(
		commit: (ids: string[]) => Promise<T | undefined>,
		prepareFiles?: () => Promise<void>,
		draft?: object,
		preflight?: () => Promise<Omit<PublicSubmit, "conversationId">>,
	) {
		if (reserved.current || !session.current) return;
		reserved.current = true;
		setSending(true);
		const signal = session.current.signal;
		try {
			if (preflight && client.preflightAttachment) {
				try {
					const body = await preflight();
					if (body.text) {
						const result = await client.preflightAttachment(
							{ ...body, conversationId },
							signal,
						);
						if (!result.allowed)
							throw new Error("project_attachment_unavailable");
					}
					signal.throwIfAborted();
				} catch (error) {
					route.setError(describeError(error));
					throw error;
				}
			}
			let ready = capture;
			if (capture?.pending) {
				ready = await new Promise<PendingCapture | undefined>((resolve) => {
					waiting.current = resolve;
					AbortSignal.timeout(10000).addEventListener(
						"abort",
						() => resolve(undefined),
						{ once: true },
					);
				});
				waiting.current = null;
				if (signal.aborted) return;
				if (!ready) {
					route.setError(describeError("artifact_capture_unavailable"));
					throw new Error("artifact_capture_unavailable");
				}
			}
			const prepare = async (status = route.capability) =>
				(await Promise.all([upload(manual, status), prepareFiles?.()]))[0];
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
							commit,
							draft,
						),
					)
				: await commit(await prepare());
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

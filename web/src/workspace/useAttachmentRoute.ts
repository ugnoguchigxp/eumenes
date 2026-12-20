import { useMemo, useLayoutEffect, useRef, useState } from "react";
import type { ImageInputStatus } from "../../../api/domains/inference/contracts";
import type { EumenesClient } from "../../../client";
import { describeError } from "../errorMessages";
import type { CaptureIntent, PendingCapture } from "./useArtifactCapture";
import type { DraftImage } from "./useChatAttachments";

export const acceptsImages = (status: ImageInputStatus | undefined) =>
	status?.primary.status === "supported" ||
	(status?.primary.status === "failed" &&
		status.fallback?.status === "supported");

export const acceptsWebp = (status: ImageInputStatus | undefined) =>
	status?.primary.status === "supported" &&
	(status.primary.source === "codex-sdk" ||
		(status.primary.source === "larm" &&
			status.primary.chatInput?.images.mimeTypes.includes("image/webp")));

export function isWebp(item: DraftImage) {
	return (
		item.source.kind === "file" &&
		(item.source.file.type === "image/webp" ||
			(!item.source.file.type && /\.webp$/i.test(item.name)))
	);
}

export function useAttachmentRoute(
	client: EumenesClient,
	settingsRevision: number | undefined,
	manualCount: number,
	opening?: PendingCapture,
) {
	const capture = opening?.item;
	const [failure, fail] = useState<{ key?: string; error?: string }>();
	const setError = (error?: string) => fail({ key: opening?.key, error });
	const error = failure?.key === opening?.key ? failure?.error : undefined;
	const [previews] = useState(
		() =>
			new WeakMap<
				CaptureIntent,
				{
					revision: number;
					id: string;
					retry?: { draft?: object; ids: string[] };
				}
			>(),
	);
	const [version, refresh] = useState(0);
	const request = useMemo(
		() =>
			manualCount || capture
				? { client, capture, settingsRevision, version, token: Symbol() }
				: null,
		[client, capture, settingsRevision, version, manualCount],
	);
	const [response, setResponse] = useState<{
		token: symbol;
		status?: ImageInputStatus;
		error?: string;
	}>();
	const result = useRef<Promise<ImageInputStatus | undefined> | undefined>(
		undefined,
	);
	useLayoutEffect(() => {
		if (!request) {
			result.current = undefined;
			return;
		}
		const controller = new AbortController();
		const { signal } = controller;
		result.current = request.client
			.imageInput(signal)
			.then((status) => {
				if (signal.aborted) return;
				const item = request.capture;
				if (item && !previews.has(item) && acceptsWebp(status))
					previews.set(item, { revision: status.revision, id: item.id });
				setResponse({
					token: request.token,
					status,
					error: acceptsImages(status)
						? undefined
						: "選択中の接続先の画像入力を確認できません。接続先を確認してください。",
				});
				return status;
			})
			.catch((e) => {
				if (!signal.aborted)
					setResponse({ token: request.token, error: describeError(e) });
				return undefined;
			});
		return () => controller.abort();
	}, [request, previews]);
	const checked = response?.token === request?.token ? response : undefined;
	const capability = checked?.status;
	const preview = capture && previews.get(capture);
	const changed = !!(
		preview &&
		capability &&
		preview.revision !== capability.revision
	);
	const confirmRoute =
		changed && acceptsWebp(capability) && capture
			? () => {
					previews.set(capture, {
						revision: capability.revision,
						id: crypto.randomUUID(),
					});
					setResponse({ ...checked!, error: undefined });
					setError(undefined);
				}
			: undefined;
	return {
		capability,
		checking: !!request && !checked,
		error: request || opening?.pending ? (error ?? checked?.error) : undefined,
		setError,
		result,
		previews,
		changed,
		confirmRoute,
		checkConnection: () => {
			setError(undefined);
			refresh((current) => current + 1);
		},
	};
}

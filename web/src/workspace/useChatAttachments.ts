import { useSettings } from "../domains/settings";
import type { ImageInputStatus } from "../../../api/domains/inference/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EumenesClient } from "../../../client";
import {
	attachmentLimits,
	type Attachment,
} from "../../../api/domains/conversation/contracts";
import { describeError } from "../errorMessages";
import { useChatFiles } from "./useChatFiles";
import {
	imageContentUrl,
	libraryLoadError,
	libraryPickerItems,
	useImageLibrary,
} from "../media/use-image-library";

import {
	acceptsImages,
	acceptsWebp,
	isWebp,
	useAttachmentRoute,
} from "./useAttachmentRoute";
import type { PendingCapture } from "./useArtifactCapture";
import { useImageSend } from "./useImageSend";

/** A device file is uploaded on send; a library image is converted to an attachment on send. */
export type DraftImage = {
	id: string;
	name: string;
	url: string;
	source: { kind: "file"; file: File } | { kind: "library"; imageId: string };
	saved?: Attachment;
};
export function useChatAttachments(
	client: EumenesClient,
	conversationId: string,
	capture?: PendingCapture,
) {
	const settingsRevision = useSettings(client).data?.revision;
	// The other files a message carries are shared files, uploaded beside the images on send.
	const files = useChatFiles(client, conversationId);
	const [manual, setItems] = useState<DraftImage[]>([]);
	const current = useRef(manual);
	const shot = capture?.item;
	const items = manual;
	const count = manual.length + (shot ? 1 : 0);
	const route = useAttachmentRoute(
		client,
		settingsRevision,
		manual.length,
		capture,
	);
	const { capability, checking, error, setError, checkConnection } = route;
	const { changed, confirmRoute } = route;
	const blocked =
		count > attachmentLimits.maxImages
			? "画面の画像を含めて8枚までです。添付を減らしてください。"
			: !checking && (shot || items.some(isWebp)) && !acceptsWebp(capability)
				? "選択中の会話の接続先でWebPの画像入力を確認できません。画像を外すか、接続先を変更してください。"
				: changed
					? "画像の送信先の設定が変わりました。"
					: undefined;
	// A rejected selection has no preview to remove. Keep it separate from retryable upload errors.
	const [rejected, setRejected] = useState<string>();
	const [busy, setBusy] = useState(false);

	const urls = useRef(new Set<string>());
	// The saved images are read only once the library picker has been opened.
	const [libraryWanted, setLibraryWanted] = useState(false);
	const libraryQuery = useImageLibrary(client, false, libraryWanted);
	const libraryImages = useMemo(
		() => libraryPickerItems(libraryQuery.data),
		[libraryQuery.data],
	);
	useEffect(
		() => () => {
			for (const url of urls.current) URL.revokeObjectURL(url);
		},
		[],
	);
	function canAdd(count: number) {
		if (!count) return false;
		if (
			current.current.length + (shot ? 1 : 0) + count <=
			attachmentLimits.maxImages
		)
			return true;
		setRejected("添付は8枚までです。画像を減らしてください。");
		return false;
	}
	function append(images: DraftImage[]) {
		setRejected(undefined);
		current.current = [...current.current, ...images];
		setItems(current.current);
		checkConnection();
	}
	function add(files: File[]) {
		if (!canAdd(files.length)) return;
		if (files.some((f) => f.size > attachmentLimits.maxBytes)) {
			setRejected("1画像は3 MiBまでです。小さくして追加してください。");
			return;
		}
		if (
			files.some(
				(f) =>
					![
						"image/jpeg",
						"image/png",
						"image/bmp",
						"image/x-ms-bmp",
						"image/webp",
					].includes(f.type) &&
					!(f.type === "" && /\.(jpe?g|png|bmp|webp)$/i.test(f.name)),
			)
		) {
			setRejected("JPG・PNG・BMP・WebPの画像を選んでください。");
			return;
		}
		const appended = files.map((file): DraftImage => {
			const url = URL.createObjectURL(file);
			urls.current.add(url);
			return {
				id: crypto.randomUUID(),
				name: file.name,
				url,
				source: { kind: "file", file },
			};
		});
		append(appended);
	}
	/** Attachments the host already saved (e.g. a still with its detections from another screen). */
	function addSaved(saved: { attachment: Attachment; file: File }[]) {
		const fresh = saved.filter(
			(s) => !current.current.some((i) => i.id === s.attachment.id),
		);
		if (!canAdd(fresh.length)) return;
		const appended = fresh.map(({ attachment, file }): DraftImage => {
			const url = URL.createObjectURL(file);
			urls.current.add(url);
			return {
				id: attachment.id,
				name: file.name,
				url,
				source: { kind: "file", file },
				saved: attachment,
			};
		});
		append(appended);
	}
	/** Saved library images, shown from the library and converted to attachments on send. */
	function addLibrary(images: { id: string; title: string }[]) {
		const fresh = images.filter(
			(image) =>
				!current.current.some(
					(i) => i.source.kind === "library" && i.source.imageId === image.id,
				),
		);
		if (!canAdd(fresh.length)) return;
		const appended = fresh.map((image): DraftImage => ({
			id: crypto.randomUUID(),
			name: image.title,
			url: imageContentUrl(image.id),
			source: { kind: "library", imageId: image.id },
		}));
		append(appended);
	}
	function remove(id: string) {
		const item = current.current.find((i) => i.id === id);
		if (item && urls.current.has(item.url)) {
			URL.revokeObjectURL(item.url);
			urls.current.delete(item.url);
		}
		current.current = current.current.filter((i) => i.id !== id);
		setItems(current.current);
		setError(undefined);
	}
	async function upload(
		snapshot: DraftImage[],
		status: ImageInputStatus | undefined = capability,
	) {
		setBusy(true);
		setError(undefined);
		try {
			if (snapshot.length > attachmentLimits.maxImages)
				throw new Error("image_count_exceeded");
			if (snapshot.some(isWebp) && !acceptsWebp(status))
				throw new Error("image_format_unsupported");
			if (snapshot.length && !acceptsImages(status))
				throw new Error(
					status?.primary.status === "unsupported"
						? "image_not_supported"
						: "image_capability_unknown",
				);
			const ids: string[] = [];
			for (const item of snapshot) {
				const saved =
					item.saved ??
					(item.source.kind === "file"
						? await client.uploadAttachment(
								conversationId,
								item.id,
								item.source.file,
							)
						: await client.attachLibraryImage(
								conversationId,
								item.id,
								item.source.imageId,
							));
				item.saved = saved;
				ids.push(saved.id);
			}
			return ids;
		} catch (e) {
			setError(describeError(e));
			throw e;
		} finally {
			setBusy(false);
		}
	}
	const { sending, sendImages } = useImageSend(
		client,
		conversationId,
		manual,
		capture,
		settingsRevision,
		route,
		upload,
		clear,
	);
	function clear(snapshot: DraftImage[]) {
		for (const item of snapshot) remove(item.id);
	}
	return {
		items,
		count,
		shot,
		capability,
		add,
		addSaved,
		addLibrary,
		library: {
			images: libraryImages,
			loading: libraryWanted && libraryQuery.isPending,
			error: libraryQuery.error ? libraryLoadError : undefined,
			/** Reads the list on first open, then refreshes it on each later open. */
			open: () => {
				if (libraryWanted) void libraryQuery.refetch();
				else setLibraryWanted(true);
			},
			refresh: () => void libraryQuery.refetch(),
		},
		remove,
		upload,
		clear,
		sendImages,
		voiceDraft: {
			rejected: rejected ?? blocked,
			sendImages: count || capture?.pending ? sendImages : undefined,
		},
		busy: busy || (checking && !shot) || sending,
		preparing: capture?.pending || (!!shot && (checking || sending)),
		skipCapture:
			capture && (capture.pending || shot)
				? () => {
						capture.finish();
						setError(undefined);
					}
				: undefined,
		confirmRoute,
		blocked,
		rejected,
		discardRejected: () => setRejected(undefined),
		error: blocked ?? error,
		files,
	};
}

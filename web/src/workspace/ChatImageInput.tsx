import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { DropdownMenu } from "@eumenes/design-system";
import { attachmentLimits } from "../../../api/domains/conversation/contracts";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { Button, Modal } from "../design-system";
import type { WorkspaceState } from "./useWorkspace";
import { CHAT_FILE_ACCEPT } from "./useChatFiles";

const ImagePicker = lazy(() =>
	import("@eumenes/design-system").then(({ ImagePicker }) => ({
		default: ImagePicker,
	})),
);

/** Menu glyphs share the composer's line-icon style (folder: device files, stacked frames: library). */
function MenuIcon({ children }: { children: ReactNode }) {
	return (
		<svg
			width="16"
			height="16"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			{children}
		</svg>
	);
}

export function ChatImageInput({ state }: { state: WorkspaceState }) {
	const picker = useRef<HTMLInputElement>(null);
	const filePicker = useRef<HTMLInputElement>(null);
	const files = state.attachments.files;
	const [libraryOpen, setLibraryOpen] = useState(false);
	const images = state.attachments;
	const library = images.library;
	const remaining =
		attachmentLimits.maxImages - (images.count ?? images.items.length);
	// A saved image already in the draft is shown but cannot be chosen again.
	const attached = new Set(
		images.items.flatMap((item) =>
			item.source.kind === "library" ? [item.source.imageId] : [],
		),
	);
	const choices = libraryOpen
		? library.images.map((image) =>
				attached.has(image.id)
					? { ...image, disabledReason: "添付済み" }
					: image,
			)
		: [];
	return (
		<>
			<input
				ref={picker}
				type="file"
				accept="image/jpeg,image/png,image/bmp,image/webp,.jpg,.jpeg,.png,.bmp,.webp"
				multiple
				hidden
				aria-label="添付画像を選択"
				onChange={(e) => {
					images.add(Array.from(e.target.files ?? []));
					e.target.value = "";
				}}
			/>
			<input
				ref={filePicker}
				type="file"
				accept={CHAT_FILE_ACCEPT}
				multiple
				hidden
				aria-label="添付ファイルを選択"
				onChange={(e) => {
					files.add(Array.from(e.target.files ?? []));
					e.target.value = "";
				}}
			/>
			<DropdownMenu
				side="top"
				items={[
					{
						label: "端末の画像を選ぶ…",
						icon: (
							<MenuIcon>
								<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
							</MenuIcon>
						),
						onClick: () => picker.current?.click(),
					},
					{
						label: "画像一覧から選ぶ…",
						icon: (
							<MenuIcon>
								<path d="M18 22H4a2 2 0 0 1-2-2V6" />
								<path d="m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18" />
								<circle cx="12" cy="8" r="2" />
								<rect width="16" height="16" x="6" y="2" rx="2" />
							</MenuIcon>
						),
						onClick: () => {
							library.open();
							setLibraryOpen(true);
						},
					},
					{
						label: "ファイルを選ぶ…（Markdown・PDFなど）",
						icon: (
							<MenuIcon>
								<path d="M6 3h9l4 4v14H6z" />
								<path d="M14 3v5h5" />
							</MenuIcon>
						),
						onClick: () => filePicker.current?.click(),
					},
				]}
				trigger={
					<Button
						type="button"
						variant="secondary"
						size="icon"
						aria-label="ファイルを添付"
						title="ファイルを添付（端末のJPG・PNG・BMP・WebP画像、画像一覧、またはMarkdown・PDFなどのファイル）"
						disabled={images.busy || files.busy || state.submit.isPending}
					>
						<svg
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.8"
							strokeLinecap="round"
							strokeLinejoin="round"
							aria-hidden="true"
						>
							<path d="M12 16V4m-4 4 4-4 4 4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
						</svg>
					</Button>
				}
			/>
			<Modal
				open={libraryOpen}
				onOpenChange={setLibraryOpen}
				title="画像一覧から添付"
				description="保存した画像を選んで、送信前の添付に加えます。"
				draggable={false}
			>
				{libraryOpen && remaining <= 0 && (
					<output>
						添付は{attachmentLimits.maxImages}
						枚までです。添付を外してから選んでください。
					</output>
				)}
				{libraryOpen && remaining > 0 && (
					<ErrorBoundary label="画像一覧" onReset={() => setLibraryOpen(false)}>
						<Suspense fallback={<output>画像一覧を読み込んでいます</output>}>
							<ImagePicker
								savedOnly
								multiple
								maxSelected={remaining}
								images={choices}
								loading={library.loading}
								error={library.error}
								onRefresh={library.refresh}
								onCancel={() => setLibraryOpen(false)}
								onConfirm={(ids) => {
									setLibraryOpen(false);
									images.addLibrary(
										ids.flatMap(
											(id) =>
												library.images.find((image) => image.id === id) ?? [],
										),
									);
								}}
							/>
						</Suspense>
					</ErrorBoundary>
				)}
			</Modal>
		</>
	);
}

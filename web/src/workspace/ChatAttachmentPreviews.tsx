import { Button, Modal } from "../design-system";
import { fileSizeText } from "./useChatFiles";
import type { WorkspaceState } from "./useWorkspace";

/** A short hint that the image carries detections (sent to the model as reference data). */
function annotationLabel(data: Record<string, unknown>) {
	const objects = Array.isArray(data.objects) ? data.objects : null;
	if (!objects) return "検出情報なし";
	const labels = [
		...new Set(
			objects.flatMap((o) =>
				o &&
				typeof o === "object" &&
				typeof (o as { label?: unknown }).label === "string"
					? [(o as { label: string }).label]
					: [],
			),
		),
	];
	return labels.length
		? `検出: ${labels.slice(0, 4).join(", ")}${labels.length > 4 ? "…" : ""}`
		: "検出: なし";
}

export function ChatImagePreviews({ state }: { state: WorkspaceState }) {
	const images = state.attachments;
	const capability = images.capability;
	const input =
		capability?.primary.source === "larm"
			? capability.primary.chatInput
			: undefined;
	const shot = images.shot;
	if (
		!shot &&
		!images.preparing &&
		!images.items.length &&
		!images.error &&
		!images.rejected
	)
		return null;
	return (
		<div className="chat-image-input">
			{images.skipCapture && (
				<div className="draft-file">
					<small>
						{shot
							? `${shot.name}の画面を最初の送信直前に撮影します。通常音声も対象です。`
							: "画面を確認中です。"}
						{shot && capability && `送信先は${capability.primary.source}です。`}
					</small>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						aria-label="画面の自動添付を外す"
						disabled={images.busy}
						onClick={images.skipCapture}
					>
						×
					</Button>
				</div>
			)}
			{shot && images.preparing && <output>画面の添付を準備中です。</output>}
			{images.confirmRoute && (
				<Button
					type="button"
					size="sm"
					variant="secondary"
					onClick={images.confirmRoute}
				>
					新しい送信先で画像を使う
				</Button>
			)}
			{images.items.length > 0 && (
				<div className="draft-images" aria-label="送信する添付画像">
					{images.items.map((item) => (
						<div key={item.id} className="draft-image">
							<Modal
								title={item.name || "添付画像"}
								description="送信前の画像"
								draggable={false}
								trigger={
									<Button
										type="button"
										variant="ghost"
										aria-label={`${item.name}を確認`}
									>
										<img src={item.url} alt={item.name} />
									</Button>
								}
							>
								<img
									className="attachment-expanded"
									src={item.url}
									alt={item.name}
								/>
							</Modal>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								aria-label={`${item.name}の添付を外す`}
								disabled={images.busy || state.submit.isPending}
								onClick={() => images.remove(item.id)}
							>
								×
							</Button>
							{item.saved?.annotation && (
								<span className="draft-image-note">
									{annotationLabel(item.saved.annotation.data)}
								</span>
							)}
						</div>
					))}
				</div>
			)}
			{images.items.length > 0 && images.busy && (
				<small>画像を送信準備中</small>
			)}
			{(shot || images.items.length > 0) &&
				input?.retention.requestPayloadStored && (
					<small>
						LARMの推論監査に画像が保存されます（最長
						{Math.ceil(input.retention.maxRetentionSeconds / 86400)}日
						{input.retention.encrypted ? "・暗号化" : ""}）。
					</small>
				)}
			{!shot && images.items.length > 0 && capability?.fallback && (
				<small>
					許可済みのクラウド代替先の画像入力：
					{
						(
							{
								supported: "確認済み",
								unsupported: "未対応",
								unknown: "不明",
								failed: "確認失敗",
							} as const
						)[capability.fallback.status]
					}
					。
				</small>
			)}
			{images.rejected && (
				<div className="chat-error" role="alert">
					画像を追加できませんでした。{images.rejected}{" "}
					<Button
						type="button"
						size="sm"
						variant="secondary"
						onClick={images.discardRejected}
					>
						失敗した添付を取り消す
					</Button>
				</div>
			)}
			{images.error && (
				<p className="chat-error" role="alert">
					{images.error}
				</p>
			)}
		</div>
	);
}

/** The files besides images the next message carries: shared with the agents on send, never shown to the model. */
export function ChatFilePreviews({ state }: { state: WorkspaceState }) {
	const files = state.attachments.files;
	if (!files.items.length && !files.error) return null;
	return (
		<div className="chat-image-input">
			{files.items.length > 0 && (
				<ul className="draft-files" aria-label="送信する添付ファイル">
					{files.items.map((item) => (
						<li key={item.id} className="draft-file">
							<span className="draft-file-name">{item.name}</span>
							<small>{fileSizeText(item.size)}</small>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								aria-label={`${item.name}の添付を外す`}
								disabled={files.busy || state.submit.isPending}
								onClick={() => files.remove(item.id)}
							>
								×
							</Button>
						</li>
					))}
				</ul>
			)}
			{files.items.length > 0 && (
				<small>
					{files.busy
						? "ファイルを送信準備中"
						: "ファイルは会話の一時ファイルとして担当に渡せます（サーバーの再起動で消えます）。"}
				</small>
			)}
			{files.error && (
				<p className="chat-error" role="alert">
					{files.error}
				</p>
			)}
		</div>
	);
}

export default function ChatAttachmentPreviews({
	state,
}: {
	state: WorkspaceState;
}) {
	return (
		<>
			<ChatImagePreviews state={state} />
			<ChatFilePreviews state={state} />
		</>
	);
}

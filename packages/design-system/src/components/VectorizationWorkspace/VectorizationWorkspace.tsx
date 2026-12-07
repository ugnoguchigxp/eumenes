import { useState, type FormEvent } from "react";
import { ArrowLeft, Download, Grid2X2 } from "lucide-react";
import { Button } from "../Button";
import {
	GenerationStatus,
	type GenerationStatusProps,
} from "../GenerationStatus";
import { ImageGrid, ImagePicker, type ImageGridItem } from "../ImagePicker";
import { ImageFrame } from "../ImageViewer/ImageFrame";
import "./VectorizationWorkspace.css";

type Source = { ref: string; name: string; url?: string };
type Options = { maxNewTokens: number; temperature: number };
type HistoryItem = ImageGridItem & {
	createdAt: string;
	statusTitle: string;
	downloadable: boolean;
};
type View = "conversion" | "history" | "attachments" | "saved";
type Job = {
	id: string;
	source: Source;
	options: Options;
	status: GenerationStatusProps["status"];
	statusTitle: string;
	description?: string;
	cancelling?: boolean;
	artifact?: { name: string; url?: string };
};
export type VectorizationWorkspaceProps = {
	available: boolean;
	busy: boolean;
	pending?: boolean;
	message?: string;
	attachments: readonly Source[];
	savedImages: readonly ImageGridItem[];
	savedImagesLoading?: boolean;
	savedImagesError?: string;
	selectedJob?: Job;
	history: readonly HistoryItem[];
	onConvert(input: { imageRef: string } & Options): void;
	onCancel(id: string): void;
	onDownload(id: string): void;
	onSelectJob(id: string): void;
	onRefreshImages(): void;
};
function PreviewFrame({
	label,
	media,
}: {
	label: string;
	media?: { name: string; url?: string };
}) {
	return (
		<figure className="vectorization-preview">
			<figcaption>{label}</figcaption>
			<div className="vectorization-preview-image">
				{media?.url ? (
					<ImageFrame src={media.url} alt={label} />
				) : (
					<span>{media ? "読み込み中…" : "—"}</span>
				)}
			</div>
			{media && (
				<div className="vectorization-preview-name" title={media.name}>
					{media.name}
				</div>
			)}
		</figure>
	);
}

const historyTime = new Intl.DateTimeFormat("ja-JP", {
	month: "numeric",
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
});

function ConversionGallery({
	items,
	selectedId,
	onSelect,
	onDownload,
}: {
	items: readonly HistoryItem[];
	selectedId?: string;
	onSelect(id: string): void;
	onDownload(id: string): void;
}) {
	const saved = items.filter((item) => item.downloadable);
	const operations = items.filter((item) => !item.downloadable);
	return (
		<div className="vectorization-history">
			{saved.length > 0 ? (
				<ImageGrid
					images={saved}
					selectedId={selectedId}
					allowSelectionOnThumbnailError
					selectLabel={(item) => `${item.title}を表示`}
					onSelect={onSelect}
					renderCaption={(item) => (
						<>
							<h4 title={item.title}>{item.title}</h4>
							<p>
								<span>{item.statusTitle}</span>
								<time dateTime={item.createdAt}>
									{historyTime.format(new Date(item.createdAt))}
								</time>
							</p>
						</>
					)}
					renderActions={(item) => (
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={`${item.title}をダウンロード`}
							onClick={() => onDownload(item.id)}
						>
							<Download aria-hidden="true" />
						</Button>
					)}
				/>
			) : (
				<p className="vectorization-message">保存したSVGはまだありません。</p>
			)}
			{operations.length > 0 && (
				<details className="vectorization-history-status">
					<summary>処理状況</summary>
					<ul>
						{operations.map((item) => (
							<li key={item.id}>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() => onSelect(item.id)}
								>
									<span title={item.title}>{item.title}</span>
									<span>{item.statusTitle}</span>
								</Button>
							</li>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

export function VectorizationWorkspace(props: VectorizationWorkspaceProps) {
	const { selectedJob: job } = props;
	const [draft, setDraft] = useState<Source>();
	const [view, setView] = useState<View>("conversion");
	const source =
		draft ??
		job?.source ??
		(props.attachments.length === 1 ? props.attachments[0] : undefined);
	const sameSource = source?.ref === job?.source.ref;
	const result = sameSource ? job?.artifact : undefined;
	const disabled = props.pending || props.busy;
	function selectSource(image: Source) {
		setDraft(image);
		setView("conversion");
	}
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!source || !props.available || disabled) return;
		const form = new FormData(event.currentTarget);
		props.onConvert({
			imageRef: source.ref,
			maxNewTokens: Number(form.get("maxNewTokens")),
			temperature: Number(form.get("temperature")),
		});
	}
	return (
		<section className="vectorization-workspace" aria-label="SVG変換">
			{view !== "saved" && (
				<header className="vectorization-toolbar">
					{view === "history" && <h3>SVG一覧</h3>}
					{view === "attachments" && <h3>添付画像を選ぶ</h3>}
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() =>
							setView(view === "conversion" ? "history" : "conversion")
						}
					>
						{view === "conversion" ? (
							<>
								<Grid2X2 aria-hidden="true" /> SVG一覧
							</>
						) : (
							<>
								<ArrowLeft aria-hidden="true" /> 変換画面に戻る
							</>
						)}
					</Button>
				</header>
			)}
			{view === "history" && (
				<ConversionGallery
					items={props.history}
					selectedId={job?.id}
					onSelect={(id) => {
						setDraft(undefined);
						props.onSelectJob(id);
						setView("conversion");
					}}
					onDownload={props.onDownload}
				/>
			)}
			{view === "attachments" && (
				<ImageGrid
					images={props.attachments.map(({ ref, name, url }) => ({
						id: ref,
						title: name,
						thumbnailUrl: url,
					}))}
					selectedId={source?.ref}
					disabled={disabled}
					onSelect={(id) => {
						const image = props.attachments.find((item) => item.ref === id);
						if (image) selectSource(image);
					}}
				/>
			)}
			{view === "saved" && (
				<ImagePicker
					savedOnly
					images={props.savedImages}
					selectedId={source?.ref}
					loading={props.savedImagesLoading}
					error={props.savedImagesError}
					pending={disabled}
					onRefresh={props.onRefreshImages}
					onCancel={() => setView("conversion")}
					onConfirm={(id) => {
						const image = props.savedImages.find((item) => item.id === id);
						if (!image) return;
						selectSource({
							ref: id,
							name: image.title,
							url: image.thumbnailUrl,
						});
					}}
				/>
			)}
			<div className="vectorization-content" hidden={view !== "conversion"}>
				<form className="vectorization-form" onSubmit={submit}>
					<div className="vectorization-source">
						<div className="vectorization-source-selection">
							<span>変換する画像</span>
							<strong title={source?.name}>{source?.name ?? "未選択"}</strong>
						</div>
						<div className="vectorization-source-actions">
							{props.attachments.length > 0 && (
								<Button
									type="button"
									variant="outline"
									disabled={disabled}
									onClick={() => setView("attachments")}
								>
									添付画像を選ぶ
								</Button>
							)}
							<Button
								type="button"
								variant="outline"
								disabled={disabled}
								onClick={() => setView("saved")}
							>
								保存画像を選ぶ
							</Button>
						</div>
					</div>
					<div className="vectorization-controls">
						<details>
							<summary>変換オプション</summary>
							<div className="vectorization-options">
								<label>
									最大出力トークン
									<input
										name="maxNewTokens"
										type="number"
										min={16}
										max={30000}
										step={1}
										required
										readOnly={disabled}
										defaultValue={job?.options.maxNewTokens ?? 8192}
									/>
								</label>
								<label>
									Temperature
									<input
										name="temperature"
										type="number"
										min={0}
										max={1}
										step="any"
										required
										readOnly={disabled}
										defaultValue={job?.options.temperature ?? 0}
									/>
								</label>
							</div>
						</details>
						<Button
							type="submit"
							disabled={!source || !props.available || disabled}
						>
							SVGに変換
						</Button>
					</div>
				</form>
				<div className="vectorization-previews" data-compared={!!result}>
					<PreviewFrame label="元画像" media={source} />
					<PreviewFrame label="変換したSVG" media={result} />
				</div>
				<div className="vectorization-result">
					{job &&
						(sameSource ||
							job.status === "running" ||
							job.status === "pending") && (
							<GenerationStatus
								status={job.status}
								title={job.statusTitle}
								description={job.description}
								cancelling={job.cancelling || props.pending}
								onCancel={() => props.onCancel(job.id)}
							/>
						)}
					{result && job && (
						<Button
							type="button"
							variant="outline"
							onClick={() => props.onDownload(job.id)}
						>
							<Download size={16} aria-hidden="true" /> SVGをダウンロード
						</Button>
					)}
				</div>
			</div>
			{props.message && (
				<p role="status" className="vectorization-message">
					{props.message}
				</p>
			)}
		</section>
	);
}

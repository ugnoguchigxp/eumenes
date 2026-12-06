import { useState, type FormEvent } from "react";
import { Download } from "lucide-react";
import { Button } from "../Button";
import {
	GenerationStatus,
	type GenerationStatusProps,
} from "../GenerationStatus";
import { ImagePicker, type ImageGridItem } from "../ImagePicker";
import { ImageFrame } from "../ImageViewer/ImageFrame";
import "./VectorizationWorkspace.css";

type Source = { ref: string; name: string; url?: string };
type Options = { maxNewTokens: number; temperature: number };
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
	history: readonly { id: string; name: string }[];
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

export function VectorizationWorkspace(props: VectorizationWorkspaceProps) {
	const { selectedJob: job } = props;
	const [draft, setDraft] = useState<Source>();
	const [picker, setPicker] = useState(false);
	const source =
		draft ??
		job?.source ??
		(props.attachments.length === 1 ? props.attachments[0] : undefined);
	const sameSource = source?.ref === job?.source.ref;
	const result = sameSource ? job?.artifact : undefined;
	const choices = new Map(props.attachments.map((item) => [item.ref, item]));
	if (source) choices.set(source.ref, source);
	const disabled = props.pending || props.busy;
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
			{picker ? (
				<ImagePicker
					savedOnly
					images={props.savedImages}
					loading={props.savedImagesLoading}
					error={props.savedImagesError}
					onRefresh={props.onRefreshImages}
					onCancel={() => setPicker(false)}
					onConfirm={(id) => {
						const image = props.savedImages.find((item) => item.id === id);
						if (!image) return;
						setDraft({ ref: id, name: image.title, url: image.thumbnailUrl });
						setPicker(false);
					}}
				/>
			) : (
				<>
					<form className="vectorization-form" onSubmit={submit}>
						<div className="vectorization-source">
							<label>
								<span>変換する画像</span>
								<select
									value={source?.ref ?? ""}
									disabled={disabled}
									onChange={(event) => {
										setDraft(choices.get(event.currentTarget.value));
									}}
								>
									<option value="" disabled>
										画像を選択
									</option>
									{[...choices.values()].map((item) => (
										<option value={item.ref} key={item.ref}>
											{item.name}
										</option>
									))}
								</select>
							</label>
							<Button
								type="button"
								variant="outline"
								disabled={disabled}
								onClick={() => setPicker(true)}
							>
								保存画像を選ぶ
							</Button>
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
					{props.history.length > 1 && (
						<label className="vectorization-history">
							変換履歴
							<select
								value={job?.id ?? ""}
								onChange={(event) =>
									props.onSelectJob(event.currentTarget.value)
								}
							>
								<option value="" disabled>
									結果を選択
								</option>
								{props.history.map((item) => (
									<option value={item.id} key={item.id}>
										{item.name}
									</option>
								))}
							</select>
						</label>
					)}
				</>
			)}
			{props.message && (
				<p role="status" className="vectorization-message">
					{props.message}
				</p>
			)}
		</section>
	);
}

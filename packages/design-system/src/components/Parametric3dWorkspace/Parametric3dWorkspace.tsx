import type { ReactNode } from "react";
import { useState } from "react";
import { cn } from "../../utils/cn";
import { Badge } from "../Badge";
import { Button } from "../Button";
import { ImageGrid } from "../ImagePicker";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../Tabs";
import "./Parametric3dWorkspace.css";

type Vec3 = [number, number, number];
export type Parametric3dPart = {
	name: string;
	/** Measured size [x, y, z] in the script's unit (mm), Z-up. */
	size: Vec3;
	bboxMin?: Vec3;
	bboxMax?: Vec3;
	volume: number;
	surfaceArea?: number;
	watertight: boolean;
	/** Separate solids inside one part (e.g. four posts made by one radial()). */
	components?: number;
	tris: number;
};
export type Parametric3dDownloads = Partial<
	Record<"glb" | "stl" | "3mf" | "obj" | "step" | "png", string>
>;
export type Parametric3dModel = {
	title: string;
	parts: Parametric3dPart[];
	warnings?: string[];
	/** The Forma script the shape was measured from (read-only here). */
	script?: string;
	downloads: Parametric3dDownloads;
};
export type Parametric3dHistoryItem = {
	id: string;
	title: string;
	/** Epoch milliseconds of the last save. */
	updatedAt?: number;
	/** A rendered isometric image supplied by the host. */
	thumbnailUrl?: string;
};
/** What the workspace shares with the host's 3D viewer. */
export type Parametric3dPreviewState = {
	/** The shown model: the live draft, or a saved project chosen from the library. */
	targetKind: "works" | "projects";
	targetId: string;
	/** Changes whenever the shown shape does (draft or saved revision). */
	modelKey: string;
	partNames: string[];
	selectedPart: string | null;
	hiddenParts: string[];
	onPickPart(name: string | null): void;
};
export type Parametric3dWorkspaceProps = {
	available: boolean;
	unavailableReason?: string;
	/** The live draft from the specialist session, when one exists. */
	work:
		| (Parametric3dModel & {
				workRef: string;
				revision: number;
				dirty: boolean;
				busy: boolean;
				savedRef: string | null;
		  })
		| null;
	/** The saved project chosen from the library. */
	viewing: (Parametric3dModel & { id: string; savedRevision: number }) | null;
	history: Parametric3dHistoryItem[];
	/**
	 * The host's 3D viewer for the shown model: a project chosen from the library,
	 * unless it is the one the live draft edits (then the newer draft).
	 */
	renderPreview?: (state: Parametric3dPreviewState) => ReactNode;
	pending?: boolean;
	message?: string;
	onSelect(id: string): void;
	onSave(): void;
	onDelete(id: string, savedRevision: number): void;
	onRename(id: string, savedRevision: number, title: string): void;
	/** Back to the ordinary conversation (the draft is kept), when a session is live. */
	onReturn?(): void;
	className?: string;
};

const PART_COLORS = [
	"#5b8def",
	"#e8954a",
	"#4fb38a",
	"#c56bd6",
	"#d6c34f",
	"#4fb6c9",
	"#e06b7d",
	"#8f9bb3",
];
/** The colour of the n-th measured part; the viewer paints the same part with it. */
export const parametric3dPartColor = (index: number) =>
	PART_COLORS[index % PART_COLORS.length]!;

const FORMAT_LABELS: Array<[keyof Parametric3dDownloads, string, string]> = [
	["glb", "GLB", "表示・ゲームエンジン向け"],
	["stl", "STL", "3Dプリント向け（色なし）"],
	["3mf", "3MF", "3Dプリント向け"],
	["obj", "OBJ", "汎用メッシュ"],
	["step", "STEP", "CAD向け（平面ファセットのみ）"],
	["png", "PNG", "四面図の画像"],
];

const round = (n: number, digits = 2) => {
	const f = 10 ** digits;
	return Math.round(n * f) / f;
};
const mm = (n: number) => round(n).toLocaleString("ja-JP");
const dims = (size: Vec3) => size.map(mm).join(" × ");

/** The overall extent of all parts, from their measured boxes (never estimated). */
function overall(parts: Parametric3dPart[]): Vec3 | null {
	const boxes = parts.filter((p) => p.bboxMin && p.bboxMax);
	if (!boxes.length || boxes.length !== parts.length) return null;
	const min: Vec3 = [Infinity, Infinity, Infinity];
	const max: Vec3 = [-Infinity, -Infinity, -Infinity];
	for (const part of boxes)
		for (let i = 0; i < 3; i++) {
			min[i] = Math.min(min[i]!, part.bboxMin![i]!);
			max[i] = Math.max(max[i]!, part.bboxMax![i]!);
		}
	return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
}

function statusOf(
	work: Parametric3dWorkspaceProps["work"],
	viewing: Parametric3dWorkspaceProps["viewing"],
) {
	if (work?.busy) return { label: "担当が作成中", variant: "warning" as const };
	if (work?.dirty) return { label: "未保存", variant: "yellow" as const };
	if (work) return { label: "保存済み", variant: "success" as const };
	if (viewing) return { label: "保存したモデル", variant: "outline" as const };
	return null;
}

function Summary({ parts }: { parts: Parametric3dPart[] }) {
	const extent = overall(parts);
	const volume = parts.reduce((sum, part) => sum + part.volume, 0);
	const tris = parts.reduce((sum, part) => sum + part.tris, 0);
	const open = parts.filter((part) => !part.watertight).length;
	return (
		<dl className="parametric3d-summary">
			<div>
				<dt>外形（X × Y × Z）</dt>
				<dd>{extent ? `${dims(extent)} mm` : "—"}</dd>
			</div>
			<div>
				<dt>体積の合計</dt>
				<dd>{mm(volume)} mm³</dd>
			</div>
			<div>
				<dt>部品</dt>
				<dd>{parts.length}</dd>
			</div>
			<div>
				<dt>三角形</dt>
				<dd>{tris.toLocaleString("ja-JP")}</dd>
			</div>
			<div>
				<dt>水密</dt>
				<dd data-state={open ? "warn" : "ok"}>
					{open ? `${open}部品が水密ではありません` : "すべて水密"}
				</dd>
			</div>
		</dl>
	);
}

function PartsTable({
	parts,
	selected,
	hidden,
	onSelect,
	onToggle,
}: {
	parts: Parametric3dPart[];
	selected: string | null;
	hidden: string[];
	onSelect(name: string | null): void;
	onToggle(name: string): void;
}) {
	if (!parts.length) return <p>まだ形状がありません。</p>;
	return (
		<table className="parametric3d-parts">
			<thead>
				<tr>
					<th scope="col">表示</th>
					<th scope="col">部品</th>
					<th scope="col">大きさ (mm)</th>
					<th scope="col">体積 (mm³)</th>
					<th scope="col">水密</th>
				</tr>
			</thead>
			<tbody>
				{parts.map((part, index) => (
					<tr
						key={part.name}
						data-selected={selected === part.name}
						data-hidden={hidden.includes(part.name)}
					>
						<td>
							<input
								type="checkbox"
								aria-label={`${part.name}を表示`}
								checked={!hidden.includes(part.name)}
								onChange={() => onToggle(part.name)}
							/>
						</td>
						<td>
							<button
								type="button"
								className="parametric3d-part-name"
								aria-pressed={selected === part.name}
								onClick={() =>
									onSelect(selected === part.name ? null : part.name)
								}
							>
								<span
									className="parametric3d-swatch"
									style={{ background: parametric3dPartColor(index) }}
									aria-hidden="true"
								/>
								{part.name}
								{(part.components ?? 1) > 1 && (
									<small>（{part.components}個）</small>
								)}
							</button>
						</td>
						<td>{dims(part.size)}</td>
						<td>{mm(part.volume)}</td>
						<td>{part.watertight ? "はい" : "いいえ"}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

function PartDetail({ part }: { part: Parametric3dPart }) {
	return (
		<dl className="parametric3d-part-detail" aria-label={`${part.name}の実測`}>
			{part.bboxMin && part.bboxMax && (
				<div>
					<dt>範囲</dt>
					<dd>
						X {mm(part.bboxMin[0])}〜{mm(part.bboxMax[0])}、Y{" "}
						{mm(part.bboxMin[1])}〜{mm(part.bboxMax[1])}、Z{" "}
						{mm(part.bboxMin[2])}〜{mm(part.bboxMax[2])}
					</dd>
				</div>
			)}
			{part.surfaceArea !== undefined && (
				<div>
					<dt>表面積</dt>
					<dd>{mm(part.surfaceArea)} mm²</dd>
				</div>
			)}
			<div>
				<dt>三角形</dt>
				<dd>{part.tris.toLocaleString("ja-JP")}</dd>
			</div>
		</dl>
	);
}

function Downloads({ downloads }: { downloads: Parametric3dDownloads }) {
	const entries = FORMAT_LABELS.filter(([format]) => downloads[format]);
	if (!entries.length) return null;
	return (
		<section className="parametric3d-section" aria-label="書き出し">
			<h4>書き出し</h4>
			<div className="parametric3d-downloads">
				{entries.map(([format, label, hint]) => (
					<a key={format} href={downloads[format]} download title={hint}>
						<strong>{label}</strong>
						<small>{hint}</small>
					</a>
				))}
			</div>
		</section>
	);
}

function Rename({
	viewing,
	pending,
	onRename,
	onDelete,
}: {
	viewing: NonNullable<Parametric3dWorkspaceProps["viewing"]>;
	pending: boolean;
	onRename: Parametric3dWorkspaceProps["onRename"];
	onDelete: Parametric3dWorkspaceProps["onDelete"];
}) {
	const [title, setTitle] = useState("");
	return (
		<section className="parametric3d-section" aria-label="管理">
			<h4>管理</h4>
			<div className="parametric3d-manage">
				<label>
					<span>新しいタイトル</span>
					<input
						value={title}
						placeholder={viewing.title}
						maxLength={120}
						onChange={(event) => setTitle(event.target.value)}
					/>
				</label>
				<Button
					variant="outline"
					onClick={() =>
						title.trim() &&
						onRename(viewing.id, viewing.savedRevision, title.trim())
					}
					disabled={pending || !title.trim()}
				>
					名前を変更
				</Button>
				<Button
					variant="destructive"
					onClick={() => onDelete(viewing.id, viewing.savedRevision)}
					disabled={pending}
				>
					削除
				</Button>
			</div>
		</section>
	);
}

type Tab = "model" | "library";

/** Props only: the host supplies data, the 3D viewer and every approved operation. */
export function Parametric3dWorkspace({
	available,
	unavailableReason,
	work,
	viewing,
	history,
	renderPreview,
	pending = false,
	message,
	onSelect,
	onSave,
	onDelete,
	onRename,
	onReturn,
	className,
}: Parametric3dWorkspaceProps) {
	const showViewing = !!viewing && (!work || work.savedRef !== viewing.id);
	const shown = showViewing ? viewing : work;
	const target = showViewing
		? {
				targetKind: "projects" as const,
				targetId: viewing!.id,
				modelKey: `projects:${viewing!.id}:${viewing!.savedRevision}`,
			}
		: work
			? {
					targetKind: "works" as const,
					targetId: work.workRef,
					modelKey: `works:${work.workRef}:${work.revision}`,
				}
			: null;
	const modelKey = target?.modelKey ?? "";
	const [tab, setTab] = useState<Tab>(
		shown || !history.length ? "model" : "library",
	);
	const [selected, setSelected] = useState<string | null>(null);
	const [hidden, setHidden] = useState<string[]>([]);
	// A different model starts with every part shown and nothing selected.
	const [seenKey, setSeenKey] = useState(modelKey);
	if (seenKey !== modelKey) {
		setSeenKey(modelKey);
		setSelected(null);
		setHidden([]);
		if (modelKey && !seenKey) setTab("model");
	}
	const status = statusOf(showViewing ? null : work, viewing);
	const partNames = shown?.parts.map((part) => part.name) ?? [];
	const selectedPart = shown?.parts.find((part) => part.name === selected);
	return (
		<section
			className={cn("parametric3d-workspace", className)}
			aria-label="パラメトリック3Dモデリング"
		>
			{!available && (
				<p role="alert" className="parametric3d-alert">
					{unavailableReason ??
						"Formaを利用できないため、3Dモデリングは使えません。"}
				</p>
			)}
			<header className="parametric3d-header">
				<div className="parametric3d-heading">
					<h3>{shown ? shown.title || "無題の3Dモデル" : "3Dモデリング"}</h3>
					{status && <Badge variant={status.variant}>{status.label}</Badge>}
				</div>
				<div className="parametric3d-header-actions">
					{work && !showViewing && (
						<Button
							onClick={onSave}
							disabled={pending || work.busy || !work.dirty}
						>
							保存
						</Button>
					)}
					{work && showViewing && (
						<Button
							variant="outline"
							onClick={() => onSelect("")}
							disabled={pending}
						>
							作業中の下書きを表示
						</Button>
					)}
					{onReturn && (
						<Button variant="outline" onClick={onReturn} disabled={pending}>
							会話に戻る
						</Button>
					)}
				</div>
			</header>
			{message && (
				<output className="parametric3d-message" aria-live="polite">
					{message}
				</output>
			)}
			<Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
				<TabsList>
					<TabsTrigger value="model">モデル</TabsTrigger>
					<TabsTrigger value="library">
						ライブラリ{history.length ? `（${history.length}）` : ""}
					</TabsTrigger>
				</TabsList>
				<TabsContent
					value="model"
					forceMount
					hidden={tab !== "model"}
					className="parametric3d-pane"
				>
					{shown ? (
						<div className="parametric3d-main">
							<div className="parametric3d-stage">
								{/* Kept mounted across tabs so the viewer keeps its settings and model. */}
								{target &&
									renderPreview?.({
										...target,
										partNames,
										selectedPart: selected,
										hiddenParts: hidden,
										onPickPart: setSelected,
									})}
							</div>
							<aside className="parametric3d-side">
								<Summary parts={shown.parts} />
								{shown.warnings && shown.warnings.length > 0 && (
									<ul className="parametric3d-warnings" aria-label="警告">
										{shown.warnings.map((warning) => (
											<li key={warning}>{warning}</li>
										))}
									</ul>
								)}
								<section className="parametric3d-section" aria-label="部品">
									<h4>部品</h4>
									<PartsTable
										parts={shown.parts}
										selected={selected}
										hidden={hidden}
										onSelect={setSelected}
										onToggle={(name) =>
											setHidden((current) =>
												current.includes(name)
													? current.filter((item) => item !== name)
													: [...current, name],
											)
										}
									/>
									{selectedPart && <PartDetail part={selectedPart} />}
								</section>
								<Downloads downloads={shown.downloads} />
								{shown.script && (
									<details className="parametric3d-script">
										<summary>Formaスクリプト</summary>
										<pre>
											<code>{shown.script}</code>
										</pre>
									</details>
								)}
								{showViewing && viewing && (
									<Rename
										key={viewing.id}
										viewing={viewing}
										pending={pending}
										onRename={onRename}
										onDelete={onDelete}
									/>
								)}
							</aside>
						</div>
					) : (
						<div className="parametric3d-empty">
							<p>
								会話で「直径80mmの円形台座に、4本の支柱とスマートフォンを固定する溝を作って」のように頼むと、ここに形状と実測寸法が表示されます。
							</p>
							{history.length > 0 && (
								<Button variant="outline" onClick={() => setTab("library")}>
									保存したモデルを開く
								</Button>
							)}
						</div>
					)}
				</TabsContent>
				<TabsContent
					value="library"
					forceMount
					hidden={tab !== "library"}
					className="parametric3d-pane"
				>
					{history.length ? (
						<ImageGrid
							images={history}
							mode="view"
							selectedId={viewing?.id}
							selectLabel={(item) => `${item.title || "無題の3Dモデル"}を開く`}
							onSelect={(id) => {
								setTab("model");
								onSelect(id);
							}}
							renderCaption={(item) => (
								<>
									<h4 title={item.title}>{item.title || "無題の3Dモデル"}</h4>
									{item.updatedAt !== undefined && (
										<time dateTime={new Date(item.updatedAt).toISOString()}>
											{new Date(item.updatedAt).toLocaleString("ja-JP", {
												dateStyle: "medium",
												timeStyle: "short",
											})}
										</time>
									)}
								</>
							)}
							// Opening must not depend on the thumbnail: a failed render keeps the item usable.
							renderActions={(item) => (
								<Button
									size="sm"
									variant="ghost"
									aria-label={`${item.title || "無題の3Dモデル"}を開く（一覧から）`}
									onClick={() => {
										setTab("model");
										onSelect(item.id);
									}}
								>
									開く
								</Button>
							)}
							classNames={{ grid: "parametric3d-library" }}
						/>
					) : (
						<p className="parametric3d-empty">
							保存したモデルはまだありません。
						</p>
					)}
				</TabsContent>
			</Tabs>
		</section>
	);
}

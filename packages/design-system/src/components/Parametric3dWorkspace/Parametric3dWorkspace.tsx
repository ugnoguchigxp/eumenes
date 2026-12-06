import type { ReactNode } from "react";
import { useState } from "react";
import { cn } from "../../utils/cn";
import { Button } from "../Button";
import "./Parametric3dWorkspace.css";

export type Parametric3dPart = {
	name: string;
	/** Measured size [x, y, z] in the script's unit (mm). */
	size: [number, number, number];
	volume: number;
	watertight: boolean;
	tris: number;
};
export type Parametric3dDownloads = Partial<
	Record<"glb" | "stl" | "3mf" | "obj" | "step" | "png", string>
>;
export type Parametric3dModel = {
	title: string;
	parts: Parametric3dPart[];
	downloads: Parametric3dDownloads;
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
	/** The saved project chosen from the history. */
	viewing: (Parametric3dModel & { id: string; savedRevision: number }) | null;
	history: { id: string; title: string }[];
	/** The host's 3D viewer for the shown model (work draft first, else viewing). */
	preview?: ReactNode;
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

const FORMAT_LABELS: Array<[keyof Parametric3dDownloads, string]> = [
	["glb", "GLB"],
	["stl", "STL"],
	["3mf", "3MF"],
	["obj", "OBJ"],
	["step", "STEP"],
	["png", "プレビュー画像"],
];

function PartsTable({ parts }: { parts: Parametric3dPart[] }) {
	if (!parts.length) return <p>まだ形状がありません。</p>;
	return (
		<table className="parametric3d-parts">
			<thead>
				<tr>
					<th>部位</th>
					<th>大きさ (mm)</th>
					<th>体積 (mm³)</th>
					<th>水密</th>
				</tr>
			</thead>
			<tbody>
				{parts.map((part) => (
					<tr key={part.name}>
						<td>{part.name}</td>
						<td>
							{part.size.map((n) => Math.round(n * 1000) / 1000).join(" × ")}
						</td>
						<td>{Math.round(part.volume * 1000) / 1000}</td>
						<td>{part.watertight ? "はい" : "いいえ"}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

function Downloads({ downloads }: { downloads: Parametric3dDownloads }) {
	const entries = FORMAT_LABELS.filter(([format]) => downloads[format]);
	if (!entries.length) return null;
	return (
		<div className="parametric3d-downloads" aria-label="書き出し">
			{entries.map(([format, label]) => (
				<a key={format} href={downloads[format]} download>
					{label}で保存
				</a>
			))}
			{downloads.step && (
				<small>
					STEPは平面ファセットのみで、曲面の正確な形状ではありません。
				</small>
			)}
		</div>
	);
}

export function Parametric3dWorkspace({
	available,
	unavailableReason,
	work,
	viewing,
	history,
	preview,
	pending = false,
	message,
	onSelect,
	onSave,
	onDelete,
	onRename,
	onReturn,
	className,
}: Parametric3dWorkspaceProps) {
	const [renameTitle, setRenameTitle] = useState("");
	const shown = work ?? viewing;
	return (
		<section
			className={cn("parametric3d-workspace", className)}
			aria-label="パラメトリック3Dモデリング"
		>
			{!available && (
				<p role="alert">
					{unavailableReason ??
						"Formaを利用できないため、3Dモデリングは使えません。"}
				</p>
			)}
			{message && <output>{message}</output>}
			{onReturn && (
				<div>
					<Button onClick={onReturn} disabled={pending}>
						会話に戻る
					</Button>
				</div>
			)}
			<div className="parametric3d-main">
				<div className="parametric3d-preview">{preview}</div>
				{shown ? (
					<div className="parametric3d-detail">
						<h3>{shown.title || "無題の3Dモデル"}</h3>
						{work && (
							<p>
								{work.busy
									? "担当が作成中です"
									: work.dirty
										? "未保存の変更があります"
										: "保存済みです"}
							</p>
						)}
						<PartsTable parts={shown.parts} />
						<Downloads downloads={shown.downloads} />
						{work && (
							<Button
								onClick={onSave}
								disabled={pending || work.busy || !work.dirty}
							>
								保存
							</Button>
						)}
						{viewing && (
							<div className="parametric3d-viewing-actions">
								<label>
									タイトル
									<input
										value={renameTitle}
										placeholder={viewing.title}
										onChange={(event) => setRenameTitle(event.target.value)}
									/>
								</label>
								<Button
									onClick={() =>
										renameTitle.trim() &&
										onRename(
											viewing.id,
											viewing.savedRevision,
											renameTitle.trim(),
										)
									}
									disabled={pending || !renameTitle.trim()}
								>
									名前を変更
								</Button>
								<Button
									onClick={() => onDelete(viewing.id, viewing.savedRevision)}
									disabled={pending}
								>
									削除
								</Button>
							</div>
						)}
					</div>
				) : (
					<p>
						会話で「直径80mmの円形台座を作って」のように頼むと、ここに形状と実測が表示されます。
					</p>
				)}
			</div>
			{history.length > 0 && (
				<div className="parametric3d-history">
					<h4>保存したモデル</h4>
					<ul>
						{history.map((item) => (
							<li key={item.id}>
								<button type="button" onClick={() => onSelect(item.id)}>
									{item.title || "無題の3Dモデル"}
								</button>
							</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
}

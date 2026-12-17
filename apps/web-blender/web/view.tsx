import { useState } from "react";
import { useAction } from "@eumenes/artifact-ui";
import type { ArtifactRequest } from "@eumenes/artifact-ui/contracts";
import { Parametric3dViewer } from "../../../web/src/domains/parametric3d";
import type { CadCamera } from "../../../web/src/domains/parametric3d";
import type { Parametric3dApi } from "../../../web/src/domains/parametric3d";
import { Library, type LibraryPort } from "./library";
import { Measurements } from "./measurements";
import "./studio.css";

type Vec = [number, number, number];
export type Report = {
	parts: Record<
		string,
		{
			size: Vec;
			bbox_min: Vec;
			bbox_max: Vec;
			volume: number;
			tris?: number;
			surface_area?: number;
			watertight?: boolean;
		}
	>;
	isolated?: string[];
	warnings?: string[];
	findings?: { code: string; message: string }[];
	checks: {
		expected: {
			kind: string;
			part?: string;
			a?: string;
			b?: string;
			degrees?: number;
		};
		actual: Vec | number | string | null;
		passed: boolean;
	}[];
	contacts: { a: string; b: string; kind: string }[];
};
export type Scene = {
	sceneId: string;
	projectId?: number;
	projectTitle?: string;
	revision: number;
	glbHash: string;
	label: string;
	report: Report;
	source: string;
	partIds: Record<string, string>;
};
type Summary = {
	id: string;
	status: string;
	label: string | null;
	baseRevision: number;
	error: string | null;
};
export type Candidate = Summary & {
	original?: {
		title: string;
		version: number;
		draft: boolean;
		parts: { name: string; size: Vec; volume: number }[];
	};
	hash: string | null;
	report: Report | null;
	differences: { id: string; name: string; fields: string[]; kind: string }[];
	outsideScope: unknown[];
};
export type StudioData = {
	projects?: LibraryPort["projects"];
	libraryVersion?: number;
	scene: Scene;
	candidates: Summary[];
	operations: {
		id: string;
		status: string;
		error?: string;
		revision?: number;
	}[];
	saved: { id: string; label: string; revision: number }[];
};
type Download =
	"glb" | "png" | "forma" | "json" | "stl" | "3mf" | "obj" | "step";
export type BlenderResource = Pick<
	StudioData,
	"scene" | "operations" | "saved"
> & {
	kind: "web-blender";
	library: LibraryPort;
	opening: boolean;
	revision: number;
	viewId: string;
	focus?: string;
	items: Summary[];
	candidate?: Candidate;
	comparing: boolean;
	archived: boolean;
	online: boolean;
	ready: boolean;
	confirmed: boolean;
	modelKey: string;
	content: Parametric3dApi;
	error?: string;
	pick(name: string | null): void;
	compare(active: boolean): void;
	select(id: string): void;
	show(id?: string): void;
	camera(key: string, value: CadCamera): void;
	download(format: Download): Promise<void>;
};
export type BlenderSnapshot =
	| BlenderResource
	| {
			kind: "web-blender";
			scene: null;
			revision: number;
			library: LibraryPort;
	  };
const status: Record<string, string> = {
	ready: "検査合格",
	invalid: "要修正",
	running: "検査中",
	failed: "失敗",
	queued: "受付済み",
	adopted: "保存済み",
	discarded: "破棄済み",
	cancelled: "取消済み",
	renamed: "名前を変更しました",
	deleted: "一覧から削除しました",
};
const checks: Record<string, string> = {
	slope: "傾斜",
	size: "外形寸法",
	span: "軸方向の寸法",
	contact: "接触",
	section: "断面",
};
const fields: Record<string, string> = {
	name: "名称",
	position: "位置",
	shape: "形状",
	material: "材質",
	pivot: "支点",
	added: "追加",
	removed: "削除",
};
const round = (n: number) => Number(n.toFixed(3));
const outputs: Download[] = [
	"glb",
	"png",
	"stl",
	"3mf",
	"obj",
	"step",
	"forma",
	"json",
];
type Send = ReturnType<typeof useAction>["send"];

function Inspector({
	data,
	send,
	busy,
}: {
	data: BlenderResource;
	send: Send;
	busy: boolean;
}) {
	const [type, setType] = useState("translate");
	const [pivot, setPivot] = useState("center");
	const { focus, scene } = data;
	const report = (data.comparing && data.candidate?.report) || scene.report;
	const part = focus && report.parts[focus];
	if (!part || !focus) return <p>部品をクリックすると数値で編集できます。</p>;
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				const form = new FormData(event.currentTarget);
				void send("blender-manual", {
					sceneId: scene.sceneId,
					baseRevision: String(scene.revision),
					viewId: data.viewId,
					selectedId: scene.partIds[focus]!,
					type,
					pivot,
					x: String(form.get("x")),
					y: String(form.get("y")),
					z: String(form.get("z")),
				});
			}}
		>
			<h4>{focus}</h4>
			<p>{part.size.map(round).join(" × ")} mm</p>
			<p>
				中心{" "}
				{part.bbox_min
					.map((n, i) => round((n + part.bbox_max[i]!) / 2))
					.join(" / ")}{" "}
				mm
			</p>
			{!(data.archived || data.comparing) && (
				<>
					<select
						aria-label="編集方法"
						value={type}
						onChange={(e) => setType(e.target.value)}
					>
						<option value="translate">移動量 (mm)</option>
						<option value="size">寸法 (mm)</option>
						<option value="rotate">回転量 (°)</option>
					</select>
					{type === "rotate" && (
						<select
							aria-label="回転支点"
							value={pivot}
							onChange={(e) => setPivot(e.target.value)}
						>
							<option value="center">中心</option>
							<option value="bottom">下端</option>
							<option value="origin">原点</option>
						</select>
					)}
					<div className="wb-axes" key={type}>
						{["x", "y", "z"].map((axis, i) => (
							<label key={axis}>
								{axis.toUpperCase()}
								<input
									name={axis}
									type="number"
									step="any"
									required
									min={type === "size" ? 0.001 : -1000000}
									max={1000000}
									defaultValue={type === "size" ? round(part.size[i]!) : 0}
								/>
							</label>
						))}
					</div>
					<button className="wb-primary" type="submit" disabled={busy}>
						適用
					</button>
				</>
			)}
		</form>
	);
}
function Review({
	data,
	send,
	busy,
}: {
	data: BlenderResource;
	send: Send;
	busy: boolean;
}) {
	const { scene, candidate: c, items } = data;
	if (!items.length)
		return <p>会話で変更を頼むと、ここに候補と検査結果が届きます。</p>;
	const stale = c && c.baseRevision !== scene.revision;
	const submit = (decision: string) =>
		c &&
		void send("blender-review", {
			decision,
			sceneId: scene.sceneId,
			baseRevision: String(scene.revision),
			viewId: data.viewId,
			id: c.id,
			hash: c.hash ?? "",
		});
	return (
		<>
			<select
				aria-label="変更候補"
				value={c?.id ?? items[0]?.id}
				onChange={(e) => data.select(e.target.value)}
			>
				{items.map((item) => (
					<option key={item.id} value={item.id}>
						{status[item.status]} · {item.label ?? item.id.slice(0, 8)}
					</option>
				))}
			</select>
			{c && (
				<>
					<p>
						<strong>{status[c.status]}</strong>　元の版 r{c.baseRevision}
					</p>
					{c.original && (
						<div>
							<strong>
								{c.original.title} · {c.original.draft ? "下書き" : "保存版"}
								{c.original.version}
							</strong>
							{!c.original.parts.length && <p>保存時の実測はありません。</p>}
							{c.original.parts.map((p) => {
								const next = c.report?.parts[p.name];
								return (
									<p key={p.name}>
										{p.name} · 保存時 {p.size.map(round).join(" × ")} mm ·{" "}
										{round(p.volume)} mm³
										<br />
										再検査{" "}
										{next
											? next.size.map(round).join(" × ") +
												" mm · " +
												round(next.volume) +
												" mm³"
											: "測定不能"}
									</p>
								);
							})}
						</div>
					)}
					{c.error && <p role="alert">{c.error}</p>}
					{stale && (
						<p role="alert">
							現在は r{scene.revision}{" "}
							です。この候補は採用できません。会話で元の依頼を再評価してください。
						</p>
					)}
					{c.differences.map((d) => (
						<p key={d.id}>
							{d.name}
							{" · "}
							{d.fields.map((f) => fields[f] ?? f).join("・") || fields[d.kind]}
						</p>
					))}
					{c.outsideScope.length > 0 && (
						<p role="alert">選択外の変更 {c.outsideScope.length} 件</p>
					)}
					{c.report?.checks.map((check, i) => (
						<p key={i} className={check.passed ? "wb-pass" : "wb-fail"}>
							{check.passed ? "✓" : "×"} {check.expected.part}{" "}
							{check.expected.a && `${check.expected.a} ↔ ${check.expected.b} `}
							{check.actual !== "FlushContact" &&
								`${checks[check.expected.kind] ?? check.expected.kind} `}
							{Array.isArray(check.actual)
								? check.actual.map(round).join(" × ")
								: typeof check.actual === "number"
									? round(check.actual)
									: check.actual === "FlushContact"
										? "面接触"
										: (check.actual ?? "測定不能")}
							{check.expected.kind === "slope" &&
							typeof check.actual === "number"
								? `°（目標 ${check.expected.degrees}°）`
								: check.expected.kind === "size" ||
									  check.expected.kind === "span"
									? " mm"
									: ""}
						</p>
					))}
					<div className="wb-row">
						{!stale && c.hash && (
							<button
								type="button"
								aria-pressed={data.comparing}
								onClick={() => data.compare(!data.comparing)}
							>
								{data.comparing ? "現行版を見る" : "候補を比較"}
							</button>
						)}
						{c.status === "ready" && (
							<button
								type="button"
								className="wb-primary"
								disabled={busy || stale || !data.comparing}
								onClick={() => submit("adopt")}
							>
								採用
							</button>
						)}
						<button
							type="button"
							disabled={!data.online || !data.ready || !data.confirmed}
							onClick={() =>
								submit(c.status === "running" ? "cancel" : "discard")
							}
						>
							{c.status === "running" ? "取消" : "破棄"}
						</button>
					</div>
				</>
			)}
		</>
	);
}
export function BlenderView({ request }: { request: ArtifactRequest }) {
	const action = useAction(request);
	const data = action.resource;
	const [failed, fail] = useState(false);
	const [visibility, hide] = useState<{ key: string; parts: string[] }>();
	if (data?.kind !== "web-blender") return null;
	if (data.scene === null)
		return (
			<section className="wb-studio">
				<p>
					Web Blender に接続待ちです。以前の作品の原稿と実測を確認できます。
				</p>
				<Library
					key={data.library.focused}
					port={data.library}
					busy
					send={action.send}
				/>
			</section>
		);
	const hidden = visibility?.key === data.modelKey ? visibility.parts : [];
	const { scene, operations, focus, archived, comparing } = data;
	const report = (comparing && data.candidate?.report) || scene.report;
	const last = operations[0];
	const busy =
		action.pending ||
		!data.online ||
		!data.ready ||
		!data.confirmed ||
		last?.status === "queued";
	return (
		<section className="wb-studio" aria-label="Web Blender">
			<header>
				<strong>
					{data.opening
						? "保存版を読み込み中"
						: (archived
								? "保存版"
								: comparing
									? "候補プレビュー"
									: "共同編集") +
							"　r" +
							scene.revision}
				</strong>
				<span>{scene.projectTitle}</span>
				<span>
					{data.online ? "● 同期中" : "接続待ち"}
					{!archived && last && ` · ${status[last.status] ?? last.status}`}
				</span>
				{archived ? (
					<button type="button" onClick={() => data.show()}>
						作業を再開
					</button>
				) : (
					<span>mm / Z ↑</span>
				)}
			</header>
			{(data.error ||
				action.status === "rejected" ||
				last?.error ||
				failed) && (
				<div role="alert">
					{data.error ||
						action.message ||
						(failed
							? "ダウンロードできませんでした。"
							: last?.error === "revision_conflict"
								? "最新版に変更されています。"
								: "操作が完了しませんでした。候補と接続を確認してください。")}
				</div>
			)}
			<Library
				key={data.library.focused}
				port={data.library}
				data={data}
				send={action.send}
				busy={busy || archived || comparing}
			/>
			<div
				className="wb-body"
				hidden={data.opening}
				style={data.opening ? { display: "none" } : undefined}
			>
				<div
					className="wb-model"
					data-rendered={data.ready ? scene.revision : undefined}
				>
					<Parametric3dViewer
						targetKind="works"
						targetId={scene.sceneId}
						api={data.content}
						modelKey={data.modelKey}
						partNames={Object.keys(report.parts)}
						selectedPart={focus ?? null}
						hiddenParts={hidden}
						onPickPart={data.pick}
						onCamera={data.camera}
					/>
					<div className="wb-parts">
						{Object.keys(report.parts).map((name) => (
							<button
								type="button"
								aria-pressed={name === focus}
								key={name}
								onClick={() => data.pick(name === focus ? null : name)}
							>
								{name}
							</button>
						))}
					</div>
				</div>
				<aside>
					{!archived && (
						<section>
							<h4>変更候補</h4>
							<Review data={data} busy={busy} send={action.send} />
						</section>
					)}
					<Measurements
						report={report}
						hidden={hidden}
						toggle={(name) =>
							hide({
								key: data.modelKey,
								parts: hidden.includes(name)
									? hidden.filter((n) => n !== name)
									: [...hidden, name],
							})
						}
					/>
					<Inspector
						key={`${scene.sceneId}-${scene.revision}-${focus}`}
						data={data}
						send={action.send}
						busy={busy}
					/>
					<section>
						<h4>保存版</h4>
						<select
							aria-label="保存版"
							value={archived ? `${scene.sceneId}-${scene.revision}` : ""}
							onChange={(e) => data.show(e.target.value || undefined)}
						>
							<option value="">現行版</option>
							{archived &&
								!data.saved.some((s) => s.revision === scene.revision) && (
									<option value={`${scene.sceneId}-${scene.revision}`}>
										r{scene.revision} · {scene.label}
									</option>
								)}
							{data.saved.map((s) => (
								<option key={s.id} value={s.id}>
									r{s.revision} · {s.label}
								</option>
							))}
						</select>
						<p>
							r{scene.revision}　{scene.label}
						</p>
						<div className="wb-row">
							{outputs.map((ext, i) => (
								<button
									type="button"
									key={ext}
									onClick={() => {
										fail(false);
										void data.download(ext).catch(() => fail(true));
									}}
								>
									{
										[
											"GLB",
											"四面図",
											"STL",
											"3MF",
											"OBJ",
											"STEP",
											"原稿",
											"実測",
										][i]
									}
								</button>
							))}
						</div>
						<small>
							STL は色なし。STEP は形状により平面近似を含みます。
							{comparing && "書き出し対象は採用済みの版です。"}
						</small>
						<details>
							<summary>保存版の原稿と実測</summary>
							<small>GLB SHA-256　{scene.glbHash}</small>
							<pre>{scene.source}</pre>
							<pre>{JSON.stringify(scene.report, null, 2)}</pre>
						</details>
					</section>
				</aside>
			</div>
		</section>
	);
}

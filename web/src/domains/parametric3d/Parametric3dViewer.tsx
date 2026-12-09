import { parametric3dPartColor } from "@eumenes/design-system";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../../client/transport";
import { GlbTooLargeError, type Parametric3dApi } from "./api";
import { publishSelection } from "./selection";
import type {
	CadBackground,
	CadProjection,
	CadScene,
	CadStyle,
	CadView,
} from "./cad-scene";
import "./Parametric3dViewer.css";

type Loaded = { key: string; error?: string };

function failure(cause: unknown) {
	if (cause instanceof GlbTooLargeError)
		return "ファイルが大きすぎるため表示できません（64 MiB まで）。";
	if (cause instanceof ApiError && cause.status === 404)
		return "3Dモデルが見つかりません。";
	if (cause instanceof ApiError && cause.status === 503)
		return "Forma（3Dモデリングエンジン）を利用できません。";
	return "3Dモデルを読み込めませんでした。";
}

const VIEWS: Array<[CadView, string]> = [
	["iso", "等角"],
	["front", "正面"],
	["right", "右"],
	["top", "上"],
	["back", "背面"],
	["left", "左"],
];
const STYLES: Array<[CadStyle, string]> = [
	["edges", "稜線"],
	["shaded", "陰影"],
	["wireframe", "ワイヤー"],
	["xray", "透過"],
];

function Toggle({
	pressed,
	onClick,
	children,
	title,
}: {
	pressed?: boolean;
	onClick(): void;
	children: string;
	title?: string;
}) {
	return (
		<button
			type="button"
			aria-pressed={pressed}
			title={title}
			onClick={onClick}
		>
			{children}
		</button>
	);
}

/**
 * The CAD-style preview of one Forma model, read through the authenticated API
 * (never a URL with a credential). The model reloads whenever `modelKey` changes,
 * so every accepted revision of a draft is shown; GPU resources are released.
 */
export function Parametric3dViewer({
	targetKind,
	targetId,
	version,
	modelKey,
	partNames,
	selectedPart,
	hiddenParts,
	onPickPart,
	api,
}: {
	targetKind: "works" | "projects";
	targetId: string;
	/** A saved version of the project; omitted: the draft or the latest save. */
	version?: number;
	modelKey: string;
	partNames: string[];
	selectedPart: string | null;
	hiddenParts: string[];
	onPickPart(name: string | null): void;
	api: Parametric3dApi;
}) {
	const frame = useRef<HTMLDivElement>(null);
	const scene = useRef<CadScene | null>(null);
	const [loaded, setLoaded] = useState<Loaded>();
	const [style, setStyle] = useState<CadStyle>("edges");
	const [projection, setProjection] = useState<CadProjection>("perspective");
	const [background, setBackground] = useState<CadBackground>("dark");
	const [guides, setGuides] = useState({
		grid: true,
		dimensions: true,
		axes: true,
	});
	const [section, setSection] = useState<number | null>(null);
	const [gridStep, setGridStep] = useState<number | null>(null);
	const settings = useRef({
		style,
		projection,
		background,
		guides,
		section,
		selectedPart,
		hiddenParts,
		partNames,
		onPickPart,
	});
	// The latest settings, read by the loader and the pick callback (not during render).
	useEffect(() => {
		settings.current = {
			style,
			projection,
			background,
			guides,
			section,
			selectedPart,
			hiddenParts,
			partNames,
			onPickPart,
		};
	});
	const key = `${targetKind}:${targetId}:${modelKey}`;
	// The selection is what the screen reports as its focus (the part, never free text).
	useEffect(() => {
		publishSelection(
			selectedPart
				? {
						targetKind,
						targetId,
						...(version !== undefined ? { version } : {}),
						part: selectedPart,
					}
				: null,
		);
	}, [targetKind, targetId, version, selectedPart]);
	useEffect(() => () => publishSelection(null), []);
	useEffect(() => {
		const abort = new AbortController();
		let disposed = false;
		let created: CadScene | undefined;
		void (async () => {
			try {
				const [{ createCadScene }, bytes] = await Promise.all([
					import("./cad-scene"),
					api.content(targetKind, targetId, abort.signal, version),
				]);
				if (disposed || !frame.current) return;
				const now = settings.current;
				created = createCadScene(frame.current, {
					background: now.background,
					colors: parametric3dPartColor,
					onPick: (name) => settings.current.onPickPart(name),
					onGrid: setGridStep,
				});
				scene.current = created;
				created.setStyle(now.style);
				created.setGuides(now.guides);
				created.setSection(now.section);
				created.setHidden(now.hiddenParts);
				created.setSelected(now.selectedPart);
				await created.show(bytes, now.partNames);
				// Settings changed while the model was parsing win over the ones read before.
				const latest = settings.current;
				created.setStyle(latest.style);
				created.setGuides(latest.guides);
				created.setSection(latest.section);
				created.setBackground(latest.background);
				created.setHidden(latest.hiddenParts);
				created.setSelected(latest.selectedPart);
				created.setProjection(latest.projection);
				if (!disposed) setLoaded({ key });
			} catch (cause) {
				if (!disposed) setLoaded({ key, error: failure(cause) });
			}
		})();
		return () => {
			disposed = true;
			abort.abort();
			created?.dispose();
			scene.current = null;
		};
	}, [key, api, targetKind, targetId, version]);
	useEffect(() => scene.current?.setSelected(selectedPart), [selectedPart]);
	useEffect(() => scene.current?.setHidden(hiddenParts), [hiddenParts]);
	const current = loaded?.key === key ? loaded : undefined;
	return (
		<section
			className="parametric3d-viewer"
			aria-label="3Dモデルの表示"
			data-background={background}
		>
			<div className="parametric3d-toolbar" role="toolbar" aria-label="視点">
				<div className="parametric3d-toolgroup" aria-label="視点">
					{VIEWS.map(([view, label]) => (
						<Toggle
							key={view}
							onClick={() => scene.current?.setView(view)}
							title={`${label}から見る`}
						>
							{label}
						</Toggle>
					))}
				</div>
				<div className="parametric3d-toolgroup" aria-label="表示方法">
					{STYLES.map(([value, label]) => (
						<Toggle
							key={value}
							pressed={style === value}
							onClick={() => {
								setStyle(value);
								scene.current?.setStyle(value);
							}}
						>
							{label}
						</Toggle>
					))}
				</div>
				<div className="parametric3d-toolgroup" aria-label="投影と補助線">
					<Toggle
						pressed={projection === "orthographic"}
						title="平行投影（寸法を歪めずに見る）"
						onClick={() => {
							const next =
								projection === "perspective" ? "orthographic" : "perspective";
							setProjection(next);
							scene.current?.setProjection(next);
						}}
					>
						平行投影
					</Toggle>
					{(
						[
							["dimensions", "寸法"],
							["grid", "方眼"],
							["axes", "座標軸"],
						] as const
					).map(([name, label]) => (
						<Toggle
							key={name}
							pressed={guides[name]}
							onClick={() => {
								const next = { ...guides, [name]: !guides[name] };
								setGuides(next);
								scene.current?.setGuides(next);
							}}
						>
							{label}
						</Toggle>
					))}
					<Toggle
						pressed={background === "dark"}
						title="背景の明暗"
						onClick={() => {
							const next = background === "dark" ? "light" : "dark";
							setBackground(next);
							scene.current?.setBackground(next);
						}}
					>
						暗い背景
					</Toggle>
				</div>
			</div>
			<div className="parametric3d-viewport">
				<div ref={frame} className="parametric3d-frame" />
				{!current && (
					<output className="parametric3d-viewer-status">
						Formaで形状を書き出しています
					</output>
				)}
				{current?.error && (
					<p className="parametric3d-viewer-status" role="alert">
						{current.error}
					</p>
				)}
			</div>
			<div className="parametric3d-viewer-footer">
				<label className="parametric3d-section-control">
					<input
						type="checkbox"
						checked={section !== null}
						onChange={(event) => {
							const next = event.target.checked ? 0.5 : null;
							setSection(next);
							scene.current?.setSection(next);
						}}
					/>
					断面
				</label>
				<input
					type="range"
					aria-label="断面の高さ"
					min={0.02}
					max={1}
					step={0.01}
					value={section ?? 1}
					disabled={section === null}
					onChange={(event) => {
						const next = Number(event.target.value);
						setSection(next);
						scene.current?.setSection(next);
					}}
				/>
				{gridStep !== null && (
					<span className="parametric3d-grid-step">方眼 {gridStep} mm</span>
				)}
				<small>
					左ドラッグで回転・右ドラッグで移動・ホイールで拡大。クリックで部品を選択
				</small>
			</div>
		</section>
	);
}

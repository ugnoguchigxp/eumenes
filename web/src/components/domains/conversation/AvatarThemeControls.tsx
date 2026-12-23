import { useEffect, useRef } from "react";
import type {
	AvatarBackground,
	AvatarVision,
	SnowGlobeView,
} from "../../../domains/avatar";
import type { AvatarBackdrop, AvatarTheme } from "./AvatarStage";
import { SceneryChoice } from "./SceneryChoice";
import { StageMenu } from "./StageMenu";

/** The colour picker needs a value; it shows the gradient's centre until a colour is chosen. */
const gradientCentre = "#293347";

const themeChoices: readonly { id: AvatarTheme["kind"]; label: string }[] = [
	{ id: "none", label: "なし" },
	{ id: "ribbons", label: "光のリボン" },
	{ id: "space", label: "宇宙旅行" },
	{ id: "train", label: "車窓" },
	{ id: "snow-globe", label: "スノードーム" },
	{ id: "submarine", label: "海中探索" },
	{ id: "walk", label: "散歩" },
	{ id: "ai-lab", label: "AI研究室" },
	{ id: "flight", label: "飛行" },
];
const ribbonChoices: readonly { id: AvatarTheme["ribbons"]; label: string }[] =
	[
		{ id: "subtle", label: "控えめ" },
		{ id: "standard", label: "標準" },
		{ id: "rich", label: "豊か" },
	];

/** What moves behind the model: one theme, and the ribbons' strength while they are chosen. */
function ThemeChoice({ theme }: { theme: AvatarTheme }) {
	return (
		<fieldset className="avatar-view-section" aria-label="背景テーマ">
			<div className="avatar-view-actions avatar-shaders">
				{themeChoices.map(({ id, label }) => (
					<button
						key={id}
						type="button"
						aria-pressed={theme.kind === id}
						onClick={() => theme.onKind(id)}
					>
						{label}
					</button>
				))}
			</div>
			{theme.kind === "ribbons" && (
				<fieldset className="avatar-view-section">
					<legend>光のリボンの強さ</legend>
					<div className="avatar-view-actions avatar-shaders">
						{ribbonChoices.map(({ id, label }) => (
							<button
								key={id}
								type="button"
								aria-pressed={theme.ribbons === id}
								onClick={() => theme.onRibbons(id)}
							>
								{label}
							</button>
						))}
					</div>
				</fieldset>
			)}
		</fieldset>
	);
}

const visionChoices: readonly { id: AvatarVision; label: string }[] = [
	{ id: "none", label: "通常" },
	{ id: "wireframe", label: "ワイヤーフレーム" },
	{ id: "code", label: "Code" },
	{ id: "flame", label: "Flame" },
	{ id: "pixel", label: "ドット絵" },
	{ id: "voxel", label: "ボクセル" },
];

/** The themes with nothing behind the model that a vision could draw anew. */
const plainKinds: readonly AvatarTheme["kind"][] = [
	"none",
	"ribbons",
	"snow-globe",
];
/** What of the picture stays as it is, where one might not expect it. */
function visionNote({ kind, vision }: AvatarTheme) {
	if (vision === "flame")
		return plainKinds.includes(kind)
			? "Flameは背景だけに効くので、このテーマでは変わりません"
			: "Flameは背景だけが変わります";
	return kind === "snow-globe" ? "スノードームでは人物だけが変わります" : "";
}

/** How the model and the theme are both drawn; kept whichever theme is chosen. */
function VisionChoice({ theme }: { theme: AvatarTheme }) {
	const { vision = "none", onVision } = theme;
	if (!onVision) return null;
	const note = visionNote(theme);
	return (
		<fieldset className="avatar-view-section">
			<legend>ビジョン</legend>
			<div className="avatar-view-actions avatar-shaders">
				{visionChoices.map(({ id, label }) => (
					<button
						key={id}
						type="button"
						aria-pressed={vision === id}
						onClick={() => onVision(id)}
					>
						{label}
					</button>
				))}
			</div>
			{note && <p className="avatar-view-note">{note}</p>}
		</fieldset>
	);
}

/**
 * Everything behind the model, apart from the model's own view: the theme, the chosen theme's
 * options, and the colour and the image. A press outside or Esc closes it.
 */
export function AvatarThemeControls({
	open,
	onOpenChange,
	theme,
	globe,
	onGlobeChange,
	background,
	onBackgroundChange,
	onBackgroundReset,
	backdrop,
}: {
	open: boolean;
	onOpenChange(open: boolean): void;
	/** Its own choice: the colour, the image and "既定の背景" never change it. */
	theme?: AvatarTheme;
	globe: SnowGlobeView;
	onGlobeChange(patch: Partial<SnowGlobeView>): void;
	background: AvatarBackground;
	onBackgroundChange(background: AvatarBackground): void;
	/** Back to the built-in gradient: the colour and the image go together. */
	onBackgroundReset(): void;
	backdrop?: AvatarBackdrop;
}) {
	const root = useRef<HTMLDetailsElement>(null);
	useEffect(() => {
		if (!open) return;
		// The image library opens over the menu: what is done there leaves the menu as it is.
		const covered = (event: Event) =>
			event.defaultPrevented ||
			!!document.querySelector('[role="dialog"][data-state="open"]');
		const away = (event: PointerEvent) => {
			if (!root.current?.contains(event.target as Node) && !covered(event))
				onOpenChange(false);
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || covered(event)) return;
			// Focus comes back to the menu's name only from inside it; typing elsewhere keeps it.
			if (root.current?.contains(document.activeElement))
				root.current.querySelector("summary")?.focus();
			onOpenChange(false);
		};
		document.addEventListener("pointerdown", away);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("keydown", escape);
		};
	}, [open, onOpenChange]);
	return (
		<StageMenu
			ref={root}
			label="背景テーマ"
			className="avatar-theme-controls"
			open={open}
			onOpenChange={onOpenChange}
		>
			{theme && (
				<>
					<ThemeChoice theme={theme} />
					<VisionChoice theme={theme} />
					<SceneryChoice
						theme={theme}
						globe={globe}
						onGlobeChange={onGlobeChange}
					/>
				</>
			)}
			<fieldset className="avatar-view-section">
				<legend>背景色と画像</legend>
				<label>
					背景色 <output>{background ?? "既定"}</output>
					<input
						aria-label="背景色"
						type="color"
						value={background ?? gradientCentre}
						onChange={(event) =>
							onBackgroundChange(event.currentTarget.value.toLowerCase())
						}
					/>
				</label>
				{backdrop && (
					<div className="avatar-view-actions">
						<button type="button" onClick={backdrop.onPick}>
							画像を選ぶ
						</button>
						<button
							type="button"
							disabled={!backdrop.url}
							onClick={backdrop.onClear}
						>
							画像を外す
						</button>
					</div>
				)}
				<button
					type="button"
					disabled={background === null && !backdrop?.url}
					onClick={onBackgroundReset}
				>
					既定の背景
				</button>
			</fieldset>
		</StageMenu>
	);
}

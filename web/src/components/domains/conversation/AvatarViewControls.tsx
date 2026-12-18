import {
	GLB_CHEST_UP_ZOOM,
	GLB_ZOOM_MAX,
	defaultAvatarView,
	type AvatarBackground,
	type AvatarView,
} from "../../../domains/avatar";
import {
	DEFAULT_AVATAR_SHADER_ID,
	type AvatarShaderOption,
} from "../../../domains/avatar-shader-core/contracts";
import type { AvatarBackdrop, AvatarTheme } from "./AvatarStage";

/** The colour picker needs a value; it shows the gradient's centre until a colour is chosen. */
const gradientCentre = "#293347";

const themeChoices: readonly { id: AvatarTheme["kind"]; label: string }[] = [
	{ id: "none", label: "なし" },
	{ id: "ribbons", label: "光のリボン" },
	{ id: "space", label: "宇宙旅行" },
	{ id: "train", label: "車窓" },
	{ id: "snow-globe", label: "スノードーム" },
];
const ribbonChoices: readonly { id: AvatarTheme["ribbons"]; label: string }[] =
	[
		{ id: "subtle", label: "控えめ" },
		{ id: "standard", label: "標準" },
		{ id: "rich", label: "豊か" },
	];

export function AvatarViewControls({
	shaders,
	view,
	onChange,
	background,
	onBackgroundChange,
	onBackgroundReset,
	backdrop,
	theme,
	onOpenChange,
}: {
	shaders?: readonly AvatarShaderOption[];
	view: AvatarView;
	onChange: (view: AvatarView) => void;
	background: AvatarBackground;
	onBackgroundChange: (background: AvatarBackground) => void;
	/** Back to the built-in gradient: the colour and the image go together. */
	onBackgroundReset: () => void;
	backdrop?: AvatarBackdrop;
	/** Its own choice: the colour, the image and "既定の背景" never change it. */
	theme?: AvatarTheme;
	/** Told when the panel opens or closes, so other controls can make way. */
	onOpenChange?: (open: boolean) => void;
}) {
	return (
		<details
			className="avatar-view-controls"
			onToggle={(event) => onOpenChange?.(event.currentTarget.open)}
		>
			<summary>モデルの表示調整</summary>
			<div className="avatar-view-fields">
				<label>
					ズーム <output>{Math.round(view.zoom * 100)}%</output>
					<input
						aria-label="ズーム"
						type="range"
						min={50}
						max={GLB_ZOOM_MAX * 100}
						step={1}
						value={Math.round(view.zoom * 100)}
						onChange={(event) =>
							onChange({
								...view,
								zoom: event.currentTarget.valueAsNumber / 100,
							})
						}
					/>
				</label>
				<label>
					左右の位置 <output>{Math.round(view.x * 100)}%</output>
					<input
						aria-label="左右の位置"
						type="range"
						min={-50}
						max={50}
						step={1}
						value={Math.round(view.x * 100)}
						onChange={(event) =>
							onChange({ ...view, x: event.currentTarget.valueAsNumber / 100 })
						}
					/>
				</label>
				<label>
					上下の位置 <output>{Math.round(view.y * 100)}%</output>
					<input
						aria-label="上下の位置"
						type="range"
						min={-50}
						max={50}
						step={1}
						value={Math.round(view.y * 100)}
						onChange={(event) =>
							onChange({ ...view, y: event.currentTarget.valueAsNumber / 100 })
						}
					/>
				</label>
				<div className="avatar-view-actions">
					<button
						type="button"
						aria-pressed={view.zoom === 1 && !view.x && !view.y}
						onClick={() => onChange({ ...view, ...defaultAvatarView })}
					>
						全身
					</button>
					<button
						type="button"
						aria-pressed={view.zoom === GLB_CHEST_UP_ZOOM && !view.x && !view.y}
						onClick={() =>
							onChange({
								...view,
								zoom: GLB_CHEST_UP_ZOOM,
								x: 0,
								y: 0,
							})
						}
					>
						胸上
					</button>
				</div>
				{shaders && shaders.length > 0 && (
					<fieldset className="avatar-view-section">
						<legend>シェーダー</legend>
						<div className="avatar-view-actions avatar-shaders">
							{shaders.map(({ id, label }) => (
								<button
									key={id}
									type="button"
									aria-pressed={
										(view.shading ?? DEFAULT_AVATAR_SHADER_ID) === id
									}
									onClick={() => onChange({ ...view, shading: id })}
								>
									{label}
								</button>
							))}
						</div>
					</fieldset>
				)}
				<fieldset className="avatar-view-section">
					<legend>背景</legend>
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
				{theme && (
					<fieldset className="avatar-view-section">
						<legend>背景テーマ</legend>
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
							<fieldset
								className="avatar-view-actions avatar-shaders"
								aria-label="光のリボンの強さ"
							>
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
							</fieldset>
						)}
					</fieldset>
				)}
			</div>
		</details>
	);
}

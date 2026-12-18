import {
	GLB_CHEST_UP_ZOOM,
	GLB_ZOOM_MAX,
	LIVE2D_ZOOM_MAX,
	defaultAvatarView,
	type AvatarBackground,
	type AvatarView,
} from "../../../domains/avatar";
import {
	DEFAULT_AVATAR_SHADER_ID,
	type AvatarShaderOption,
} from "../../../domains/avatar-shader-core/contracts";
import type { AvatarBackdrop, AvatarRibbons } from "./HiyoriAvatarBackground";

/** The colour picker needs a value; it shows the gradient's centre until a colour is chosen. */
const gradientCentre = "#293347";

const ribbonChoices: readonly {
	id: AvatarRibbons["strength"];
	label: string;
}[] = [
	{ id: "off", label: "なし" },
	{ id: "subtle", label: "控えめ" },
	{ id: "standard", label: "標準" },
	{ id: "rich", label: "豊か" },
];

export function HiyoriViewControls({
	threeD = false,
	shaders,
	view,
	onChange,
	background,
	onBackgroundChange,
	onBackgroundReset,
	backdrop,
	ribbons,
}: {
	threeD?: boolean;
	shaders?: readonly AvatarShaderOption[];
	view: AvatarView;
	onChange: (view: AvatarView) => void;
	background: AvatarBackground;
	onBackgroundChange: (background: AvatarBackground) => void;
	/** Back to the built-in gradient: the colour and the image go together. */
	onBackgroundReset: () => void;
	backdrop?: AvatarBackdrop;
	/** Their own choice: the colour, the image and "既定の背景" never change it. */
	ribbons?: AvatarRibbons;
}) {
	return (
		<details className="hiyori-view-controls">
			<summary>モデルの表示調整</summary>
			<div className="hiyori-view-fields">
				<label>
					ズーム <output>{Math.round(view.zoom * 100)}%</output>
					<input
						aria-label="ズーム"
						type="range"
						min={50}
						max={(threeD ? GLB_ZOOM_MAX : LIVE2D_ZOOM_MAX) * 100}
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
				<div className="hiyori-view-actions">
					{threeD && (
						<button
							type="button"
							aria-pressed={view.zoom === 1 && !view.x && !view.y}
							onClick={() => onChange({ ...view, ...defaultAvatarView })}
						>
							全身
						</button>
					)}
					<button
						type="button"
						aria-pressed={
							threeD
								? view.zoom === GLB_CHEST_UP_ZOOM && !view.x && !view.y
								: undefined
						}
						onClick={() =>
							onChange({
								...view,
								zoom: threeD ? GLB_CHEST_UP_ZOOM : 2.2,
								x: 0,
								y: 0,
							})
						}
					>
						{threeD ? "胸上" : "上半身"}
					</button>
					{!threeD && (
						<button type="button" onClick={() => onChange(defaultAvatarView)}>
							リセット
						</button>
					)}
				</div>
				{threeD && shaders && shaders.length > 0 && (
					<fieldset className="hiyori-view-section">
						<legend>シェーダー</legend>
						<div className="hiyori-view-actions hiyori-shaders">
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
				<fieldset className="hiyori-view-section">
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
						<div className="hiyori-view-actions">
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
				{ribbons && (
					<fieldset className="hiyori-view-section">
						<legend>光のリボン</legend>
						<div className="hiyori-view-actions hiyori-shaders">
							{ribbonChoices.map(({ id, label }) => (
								<button
									key={id}
									type="button"
									aria-pressed={ribbons.strength === id}
									onClick={() => ribbons.onChange(id)}
								>
									{label}
								</button>
							))}
						</div>
					</fieldset>
				)}
			</div>
		</details>
	);
}

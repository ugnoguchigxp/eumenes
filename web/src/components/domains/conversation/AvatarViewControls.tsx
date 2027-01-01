import {
	avatarOutfits,
	GLB_CHEST_UP_ZOOM,
	GLB_YAW_MAX,
	GLB_ZOOM_MAX,
	defaultAvatarView,
	type AvatarOutfit,
	type AvatarView,
} from "../../../domains/avatar";
import type {
	AvatarShaderId,
	AvatarShaderOption,
} from "../../../domains/avatar-shader-core/contracts";
import type { AvatarTheme } from "./AvatarStage";
import { StageMenu } from "./StageMenu";

/** What the figure wears, and the operation that changes it. */
export type AvatarWardrobe = {
	worn: AvatarOutfit;
	onWear(outfit: AvatarOutfit): void;
	/** Why the last choice was not saved. */
	error?: string | null;
};

/** What the figure can be drawn in, and what it is drawn in now. */
type ShaderChoice = {
	options: readonly AvatarShaderOption[];
	shown: AvatarShaderId;
	onChoose(id: AvatarShaderId): void;
	/** Why the last choice was not saved. */
	error?: string | null;
};

/** The model's own view: framing, direction, clothes and shader. What is behind it has its own menu. */
export function AvatarViewControls({
	open,
	onOpenChange,
	shader,
	view,
	onChange,
	theme,
	wardrobe,
}: {
	open: boolean;
	onOpenChange(open: boolean): void;
	shader?: ShaderChoice;
	view: AvatarView;
	onChange: (view: AvatarView) => void;
	theme?: AvatarTheme;
	wardrobe?: AvatarWardrobe;
}) {
	const yaw = view.yaw ?? 0;
	// Walking, the figure faces the road ahead and turns back by itself: no turn or focus to set.
	const walking =
		!!view.walk && theme?.kind === "walk" && theme.walk?.pace !== "bike";
	const direction =
		yaw === 0 ? "0°" : `${yaw < 0 ? "左" : "右"} ${Math.abs(yaw)}°`;
	return (
		<StageMenu label="モデルの表示調整" open={open} onOpenChange={onOpenChange}>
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
			<div className="avatar-view-actions">
				<button
					type="button"
					aria-pressed={!!view.walk}
					title="背景テーマ「散歩」の徒歩・ジョギングで、モデルが前を歩きます"
					onClick={() => onChange({ ...view, walk: !view.walk })}
				>
					モデルと歩く
				</button>
				<button
					type="button"
					title="モデルだけを隠します。背景テーマと会話はそのまま続きます"
					onClick={() => onChange({ ...view, hidden: !view.hidden })}
				>
					{view.hidden ? "モデルを表示" : "モデルを隠す"}
				</button>
			</div>
			<fieldset
				className="avatar-view-section"
				aria-label="モデルの向き"
				disabled={walking}
			>
				<label>
					モデルの回転 <output>{direction}</output>
					<input
						aria-label="モデルの回転"
						aria-valuetext={direction}
						type="range"
						min={-GLB_YAW_MAX}
						max={GLB_YAW_MAX}
						step={1}
						value={yaw}
						onChange={(event) =>
							onChange({ ...view, yaw: event.currentTarget.valueAsNumber })
						}
					/>
				</label>
				<div className="avatar-view-actions">
					<label className="avatar-focus">
						<input
							type="checkbox"
							checked={view.focusCamera ?? true}
							onChange={(event) =>
								onChange({
									...view,
									focusCamera: event.currentTarget.checked,
								})
							}
						/>
						顔と視線をフォーカス
					</label>
					<button
						type="button"
						title="モデルの回転を0°に戻す"
						disabled={!yaw}
						onClick={() => onChange({ ...view, yaw: 0 })}
					>
						正面
					</button>
				</div>
			</fieldset>
			{wardrobe && (
				<fieldset className="avatar-view-section">
					<legend>服装</legend>
					<div className="avatar-view-actions">
						{avatarOutfits.map(({ id, label }) => (
							<button
								key={id}
								type="button"
								aria-pressed={wardrobe.worn === id}
								onClick={() => wardrobe.onWear(id)}
							>
								{label}
							</button>
						))}
					</div>
					{wardrobe.error && <p role="alert">{wardrobe.error}</p>}
				</fieldset>
			)}
			{shader && (
				<fieldset className="avatar-view-section">
					<legend>シェーダー</legend>
					<div className="avatar-view-actions avatar-shaders">
						{shader.options.map(({ id, label }) => (
							<button
								key={id}
								type="button"
								aria-pressed={shader.shown === id}
								onClick={() => shader.onChoose(id)}
							>
								{label}
							</button>
						))}
					</div>
					{shader.error && <p role="alert">{shader.error}</p>}
				</fieldset>
			)}
		</StageMenu>
	);
}

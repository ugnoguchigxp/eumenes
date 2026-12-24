import type { AvatarVision } from "../../../domains/avatar";

/**
 * The looks that the figure and the theme behind it can each be drawn in, as both menus offer them:
 * with the same names, in the same order, after "標準".
 */
export const sceneShaders: readonly {
	id: Exclude<AvatarVision, "none">;
	label: string;
}[] = [
	{ id: "anime", label: "アニメ" },
	{ id: "manga", label: "漫画" },
	{ id: "hologram", label: "ホログラム" },
	{ id: "wireframe", label: "ワイヤーフレーム" },
	{ id: "code", label: "Code" },
	{ id: "flame", label: "Flame" },
	{ id: "pixel", label: "ドット絵" },
	{ id: "voxel", label: "ボクセル" },
	{ id: "rust", label: "錆" },
];

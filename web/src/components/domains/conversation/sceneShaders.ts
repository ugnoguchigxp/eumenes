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
	{ id: "pixel", label: "ドット絵" },
	{ id: "voxel", label: "ボクセル" },
	{ id: "rust", label: "錆" },
	{ id: "metal", label: "メタル" },
	{ id: "flame", label: "火" },
	{ id: "water", label: "水" },
	{ id: "earth", label: "土" },
	{ id: "wind", label: "風" },
	{ id: "thunder", label: "雷" },
	{ id: "dark", label: "闇" },
	{ id: "light", label: "光" },
];

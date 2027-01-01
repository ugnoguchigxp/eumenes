import { effectiveBackground, type Settings } from "../contracts";

type General = Settings["general"];
type Selection = Partial<
	Pick<
		General,
		| "background"
		| "avatarOutfit"
		| "avatarShader"
		| "avatarTheme"
		| "avatarVision"
	>
>;

// The names on the figure's menu, never the background's shader.
const shaderNames: Record<General["avatarShader"], string> = {
	standard: "標準",
	anime: "アニメ",
	manga: "漫画",
	hologram: "ホログラム",
	wireframe: "ワイヤーフレーム",
	code: "Code",
	pixel: "ドット絵",
	voxel: "ボクセル",
	rust: "錆",
	metal: "メタル",
	flame: "火",
	water: "水",
	earth: "土",
	wind: "風",
	thunder: "雷",
	dark: "闇",
	light: "光",
	plush: "ぬいぐるみ",
	clay: "クレイ",
};

function shading(general: Selection, maid: boolean) {
	const shader = general.avatarShader ?? "standard";
	const theme = general.avatarTheme ?? "ribbons";
	const label = "、人物用シェーダーは" + shaderNames[shader];
	// The Web viewer can override projection locally. A saved setting cannot certify a frame.
	if (
		shader === "standard" &&
		(theme === "submarine" || (maid && theme === "space"))
	)
		return label + "（このテーマでは自動でホログラムになる場合あり）";
	if (
		shader === "manga" &&
		theme !== "none" &&
		general.avatarVision === "manga"
	)
		return label + "（背景も漫画のため白い縁取りの対象）";
	return label;
}

/** The saved selection. Only the maid has interchangeable clothes. */
export function avatarPresentation(general: Selection) {
	const avatar = effectiveBackground(general.background);
	if (avatar === "spatial") return "空間（人物なし）";
	if (avatar !== "glb-maid") return "執事（batler）" + shading(general, false);
	const outfit = {
		maid: "メイド服",
		knit: "赤いケーブルニット",
		duffle: "キャメル色のダッフルコートと青いマフラー",
	};
	return (
		"AIメイドさんの" +
		outfit[general.avatarOutfit ?? "maid"] +
		shading(general, true)
	);
}

import { test, expect } from "bun:test";
import { avatarPresentation } from "..";
import { avatarShaders } from "../contracts";

test("the saved avatar follows legacy settings and clothes only describe the maid", () => {
	expect(avatarPresentation({})).toBe(
		"AIメイドさんのメイド服、人物用シェーダーは標準",
	);
	expect(
		avatarPresentation({ background: "light-fairy", avatarOutfit: "knit" }),
	).toContain("ニット");
	expect(
		avatarPresentation({ background: "glb-maid", avatarOutfit: "duffle" }),
	).toContain("青いマフラー");
	expect(
		avatarPresentation({ background: "glb-midnight", avatarOutfit: "knit" }),
	).toBe("執事（batler）、人物用シェーダーは標準");
	expect(
		avatarPresentation({ background: "glb-batler", avatarOutfit: "maid" }),
	).toBe("執事（batler）、人物用シェーダーは標準");
	expect(
		avatarPresentation({ background: "spatial", avatarOutfit: "duffle" }),
	).toBe("空間（人物なし）");
});

test("figure shaders have distinct labels, independent of the backdrop and local projection", () => {
	const labels = [
		"標準",
		"アニメ",
		"漫画",
		"ホログラム",
		"ワイヤーフレーム",
		"Code",
		"ドット絵",
		"ボクセル",
		"錆",
		"メタル",
		"火",
		"水",
		"土",
		"風",
		"雷",
		"闇",
		"光",
		"ぬいぐるみ",
		"クレイ",
	];
	expect(
		avatarShaders.map((avatarShader) =>
			avatarPresentation({ avatarShader, avatarVision: "flame" }),
		),
	).toEqual(
		labels.map((label) => "AIメイドさんのメイド服、人物用シェーダーは" + label),
	);
	expect(avatarPresentation({ avatarTheme: "space" })).toContain(
		"自動でホログラムになる場合あり",
	);
	expect(
		avatarPresentation({ avatarTheme: "space", background: "glb-batler" }),
	).not.toContain("ホログラム");
	expect(
		avatarPresentation({ avatarTheme: "submarine", background: "glb-batler" }),
	).toContain("自動でホログラムになる場合あり");
	expect(
		avatarPresentation({ avatarTheme: "submarine", avatarShader: "plush" }),
	).not.toContain("ホログラム");
	expect(
		avatarPresentation({ avatarShader: "manga", avatarVision: "manga" }),
	).toContain("白い縁取り");
	expect(
		avatarPresentation({
			avatarTheme: "none",
			avatarShader: "manga",
			avatarVision: "manga",
		}),
	).not.toContain("白い縁取り");
	expect(
		avatarPresentation({ background: "spatial", avatarShader: "clay" }),
	).toBe("空間（人物なし）");
});

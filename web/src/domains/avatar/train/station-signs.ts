import {
	CanvasTexture,
	ClampToEdgeWrapping,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RGBAFormat,
	type Texture,
	type WebGLRenderer,
} from "three";
import { common } from "./shaders";

const ATLAS_SIZE = 1024;
const FONT = '"Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
const PAPER = "#e5e7e3";
const INK = "#1b2026";
const MUTED_INK = "#4b5560";

/** Station sign types stored in instance `aGrid.x`. */
export const SignType = {
	nameBoard: 0,
	pillarPlate: 1,
	departure: 2,
	wayfinding: 3,
	clock: 4,
	vending: 5,
	poster: 6,
} as const;

type StationInfo = {
	code: string;
	kanji: string;
	kana: string;
	romaji: string;
	color: string;
	prevKanji: string;
	prevRomaji: string;
	nextKanji: string;
	nextRomaji: string;
};

const STATIONS: readonly StationInfo[] = [
	{
		code: "EN 04",
		kanji: "桜 橋",
		kana: "さくらばし",
		romaji: "Sakurabashi",
		color: "#2b8055",
		prevKanji: "新神谷",
		prevRomaji: "Shin-Kamiya",
		nextKanji: "高輪台",
		nextRomaji: "Takanawadai",
	},
	{
		code: "EN 09",
		kanji: "霞ヶ岡",
		kana: "かすみがおか",
		romaji: "Kasumigaoka",
		color: "#29609c",
		prevKanji: "大手原",
		prevRomaji: "Otehara",
		nextKanji: "楓ヶ丘",
		nextRomaji: "Kaedegaoka",
	},
	{
		code: "EN 14",
		kanji: "潮見ヶ浜",
		kana: "しおみがはま",
		romaji: "Shiomigahama",
		color: "#be6a2b",
		prevKanji: "白浜口",
		prevRomaji: "Shirahamaguchi",
		nextKanji: "七里浦",
		nextRomaji: "Shichiriura",
	},
	{
		code: "EN 19",
		kanji: "清流台",
		kana: "せいりゅうだい",
		romaji: "Seiryudai",
		color: "#3e7248",
		prevKanji: "稲穂原",
		prevRomaji: "Inahobara",
		nextKanji: "霧ヶ峰口",
		nextRomaji: "Kirigamineguchi",
	},
];

function drawNameBoard(
	ctx: CanvasRenderingContext2D,
	s: StationInfo,
	x: number,
	y: number,
) {
	const w = 512;
	const h = 160;
	ctx.fillStyle = PAPER;
	ctx.fillRect(x, y, w, h);
	// Subtle dark inner acrylic frame.
	ctx.strokeStyle = "#8a9198";
	ctx.lineWidth = 4;
	ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
	// Horizontal line-colour band with directional chevrons.
	const bandY = y + 98;
	const bandH = 26;
	ctx.fillStyle = s.color;
	ctx.fillRect(x + 4, bandY, w - 8, bandH);
	ctx.fillStyle = PAPER;
	ctx.fillRect(x + w / 2 - 42, bandY + 4, 84, bandH - 8);
	// Prev / Next white arrows inside the band.
	ctx.font = `bold 16px ${FONT}`;
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.fillText("◀", x + 14, bandY + bandH / 2 + 1);
	ctx.textAlign = "right";
	ctx.fillText("▶", x + w - 14, bandY + bandH / 2 + 1);
	// Station code square badge on the left of the name.
	const bx = x + 124;
	const by = y + 24;
	ctx.fillStyle = s.color;
	ctx.fillRect(bx, by, 44, 52);
	ctx.fillStyle = PAPER;
	ctx.fillRect(bx + 4, by + 4, 36, 44);
	const [prefix, num] = s.code.split(" ");
	ctx.fillStyle = INK;
	ctx.textAlign = "center";
	ctx.font = `bold 12px ${FONT}`;
	ctx.fillText(prefix ?? "EN", bx + 22, by + 16);
	ctx.font = `bold 21px ${FONT}`;
	ctx.fillText(num ?? "01", bx + 22, by + 35);
	// Furigana & bold kanji.
	ctx.fillStyle = INK;
	ctx.font = `600 17px ${FONT}`;
	ctx.fillText(s.kana, x + w / 2 + 20, y + 24);
	ctx.font = `bold 44px ${FONT}`;
	ctx.fillText(s.kanji, x + w / 2 + 20, y + 66);
	// Romaji below the band.
	ctx.fillStyle = INK;
	ctx.font = `600 19px ${FONT}`;
	ctx.fillText(s.romaji, x + w / 2, y + 141);
	// Previous station (left) and next station (right).
	ctx.textAlign = "left";
	ctx.fillStyle = MUTED_INK;
	ctx.font = `600 16px ${FONT}`;
	ctx.fillText(s.prevKanji, x + 20, y + 78);
	ctx.font = `500 12px ${FONT}`;
	ctx.fillText(s.prevRomaji, x + 20, y + 141);
	ctx.textAlign = "right";
	ctx.font = `600 16px ${FONT}`;
	ctx.fillText(s.nextKanji, x + w - 20, y + 78);
	ctx.font = `500 12px ${FONT}`;
	ctx.fillText(s.nextRomaji, x + w - 20, y + 141);
}

function drawPillarPlate(
	ctx: CanvasRenderingContext2D,
	s: StationInfo,
	x: number,
	y: number,
) {
	const w = 128;
	const h = 320;
	ctx.fillStyle = PAPER;
	ctx.fillRect(x, y, w, h);
	ctx.strokeStyle = "#7a828a";
	ctx.lineWidth = 4;
	ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
	ctx.fillStyle = s.color;
	ctx.fillRect(x + 4, y + 4, w - 8, 52);
	ctx.fillStyle = PAPER;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.font = `bold 20px ${FONT}`;
	ctx.fillText(s.code, x + w / 2, y + 31);
	// Vertical kana down the center.
	const chars = [...s.kana];
	const step = Math.min(34, 188 / Math.max(chars.length, 1));
	const startY = y + 68 + (188 - step * (chars.length - 1)) / 2;
	ctx.fillStyle = INK;
	ctx.font = `bold 28px ${FONT}`;
	for (let i = 0; i < chars.length; i++) {
		ctx.fillText(chars[i]!, x + w / 2, startY + i * step);
	}
	// Bottom band + kanji + romaji.
	ctx.fillStyle = s.color;
	ctx.fillRect(x + 12, y + 264, w - 24, 6);
	ctx.fillStyle = INK;
	ctx.font = `bold 18px ${FONT}`;
	ctx.fillText(s.kanji.replace(/\s+/g, ""), x + w / 2, y + 286);
	ctx.fillStyle = MUTED_INK;
	ctx.font = `500 12px ${FONT}`;
	ctx.fillText(s.romaji, x + w / 2, y + 305);
}

function drawDepartureBoard(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
) {
	const w = 512;
	const h = 160;
	ctx.fillStyle = "#121519";
	ctx.fillRect(x, y, w, h);
	// Header strip.
	ctx.fillStyle = "#1d242d";
	ctx.fillRect(x, y, w, 34);
	ctx.fillStyle = "#2b8055";
	ctx.fillRect(x + 12, y + 6, 62, 22);
	ctx.fillStyle = PAPER;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.font = `bold 14px ${FONT}`;
	ctx.fillText("1番線", x + 43, y + 17);
	ctx.textAlign = "left";
	ctx.font = `600 14px ${FONT}`;
	ctx.fillStyle = "#d2d7dc";
	ctx.fillText("中央・海浜方面   For Chuo / Kaihin", x + 88, y + 17);
	// Row dividers.
	ctx.fillStyle = "#232a33";
	ctx.fillRect(x + 10, y + 76, w - 20, 2);
	ctx.fillRect(x + 10, y + 120, w - 20, 2);
	// Row 1: Rapid.
	ctx.fillStyle = "#d66832";
	ctx.fillRect(x + 14, y + 44, 72, 24);
	ctx.fillStyle = "#f2efe6";
	ctx.textAlign = "center";
	ctx.font = `bold 16px ${FONT}`;
	ctx.fillText("快 速", x + 50, y + 56);
	ctx.textAlign = "left";
	ctx.fillStyle = "#e8a84a";
	ctx.font = `bold 24px ${FONT}`;
	ctx.fillText("14:25", x + 102, y + 56);
	ctx.fillStyle = "#62d48c";
	ctx.font = `bold 23px ${FONT}`;
	ctx.fillText("桜橋・新神谷", x + 196, y + 56);
	ctx.textAlign = "right";
	ctx.font = `600 20px ${FONT}`;
	ctx.fillText("10両", x + w - 18, y + 56);
	// Row 2: Local.
	ctx.fillStyle = "#2e8b57";
	ctx.fillRect(x + 14, y + 86, 72, 24);
	ctx.fillStyle = "#f2efe6";
	ctx.textAlign = "center";
	ctx.font = `bold 16px ${FONT}`;
	ctx.fillText("各 停", x + 50, y + 98);
	ctx.textAlign = "left";
	ctx.fillStyle = "#e8a84a";
	ctx.font = `bold 24px ${FONT}`;
	ctx.fillText("14:32", x + 102, y + 98);
	ctx.fillStyle = "#62d48c";
	ctx.font = `bold 23px ${FONT}`;
	ctx.fillText("潮見ヶ浜", x + 196, y + 98);
	ctx.textAlign = "right";
	ctx.font = `600 20px ${FONT}`;
	ctx.fillText("8両", x + w - 18, y + 98);
	// Bottom guidance line.
	ctx.textAlign = "center";
	ctx.fillStyle = "#d99b46";
	ctx.font = `600 15px ${FONT}`;
	ctx.fillText("黄色い点字ブロックの内側でお待ちください", x + w / 2, y + 141);
	// Subtle LED matrix grid lines.
	ctx.fillStyle = "rgba(0,0,0,0.22)";
	for (let gy = y + 36; gy < y + h; gy += 4) ctx.fillRect(x, gy, w, 1);
}

function drawWayfinding(ctx: CanvasRenderingContext2D, x: number, y: number) {
	const w = 512;
	const h = 160;
	ctx.fillStyle = "#1f2630";
	ctx.fillRect(x, y, w, h);
	// Left yellow-accent exit block.
	ctx.fillStyle = "#d9aa2b";
	ctx.fillRect(x + 10, y + 12, 232, h - 24);
	ctx.fillStyle = "#1b2026";
	ctx.textAlign = "left";
	ctx.textBaseline = "middle";
	ctx.font = `bold 30px ${FONT}`;
	ctx.fillText("↑", x + 22, y + 54);
	// Minimal stair icon.
	ctx.beginPath();
	ctx.moveTo(x + 56, y + 66);
	ctx.lineTo(x + 68, y + 66);
	ctx.lineTo(x + 68, y + 56);
	ctx.lineTo(x + 80, y + 56);
	ctx.lineTo(x + 80, y + 46);
	ctx.lineTo(x + 92, y + 46);
	ctx.lineWidth = 4;
	ctx.strokeStyle = "#1b2026";
	ctx.stroke();
	ctx.font = `bold 24px ${FONT}`;
	ctx.fillText("改札・北口", x + 104, y + 54);
	ctx.font = `600 14px ${FONT}`;
	ctx.fillText("Ticket Gate / North Exit", x + 26, y + 108);
	// Right platform track block.
	ctx.fillStyle = "#2b8055";
	ctx.fillRect(x + 266, y + 30, 56, 56);
	ctx.fillStyle = PAPER;
	ctx.textAlign = "center";
	ctx.font = `bold 34px ${FONT}`;
	ctx.fillText("1", x + 294, y + 59);
	ctx.textAlign = "left";
	ctx.font = `bold 28px ${FONT}`;
	ctx.fillText("1番線", x + 338, y + 54);
	ctx.fillStyle = "#cfd6dc";
	ctx.font = `500 16px ${FONT}`;
	ctx.fillText("Track 1", x + 422, y + 56);
	ctx.font = `600 18px ${FONT}`;
	ctx.fillText("桜橋・潮見ヶ浜 方面", x + 268, y + 114);
}

function drawClockFace(ctx: CanvasRenderingContext2D, x: number, y: number) {
	const size = 256;
	const cx = x + size / 2;
	const cy = y + size / 2;
	ctx.fillStyle = "#22262b";
	ctx.fillRect(x, y, size, size);
	// Metallic outer bezel.
	ctx.beginPath();
	ctx.arc(cx, cy, 118, 0, Math.PI * 2);
	ctx.fillStyle = "#3c424a";
	ctx.fill();
	// Off-white dial.
	ctx.beginPath();
	ctx.arc(cx, cy, 108, 0, Math.PI * 2);
	ctx.fillStyle = "#e4e5e0";
	ctx.fill();
	ctx.strokeStyle = "#adb2b6";
	ctx.lineWidth = 3;
	ctx.stroke();
	// 60 minute ticks and 12 bold hour ticks.
	for (let i = 0; i < 60; i++) {
		const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
		const major = i % 5 === 0;
		const r0 = major ? 84 : 94;
		const r1 = 102;
		ctx.beginPath();
		ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
		ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
		ctx.strokeStyle = INK;
		ctx.lineWidth = major ? 5 : 2;
		ctx.stroke();
	}
	ctx.fillStyle = INK;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.font = `bold 24px ${FONT}`;
	ctx.fillText("12", cx, cy - 64);
	ctx.fillText("3", cx + 66, cy + 2);
	ctx.fillText("6", cx, cy + 68);
	ctx.fillText("9", cx - 66, cy + 2);
}

function drawVending(ctx: CanvasRenderingContext2D, x: number, y: number) {
	const w = 256;
	const h = 384;
	// Cabinet base.
	ctx.fillStyle = "#d9dbd7";
	ctx.fillRect(x, y, w, h);
	// Upper showcase housing.
	ctx.fillStyle = "#262c34";
	ctx.fillRect(x + 10, y + 12, w - 20, 224);
	ctx.fillStyle = "#e2e5df";
	ctx.fillRect(x + 16, y + 18, w - 32, 212);
	const cans = [
		"#2e7a48",
		"#58a060",
		"#3b5d8a",
		"#c85b3a",
		"#8c5a3c",
		"#2a3542",
		"#d6a438",
		"#c9cfd2",
	];
	for (let row = 0; row < 3; row++) {
		const ry = y + 26 + row * 68;
		// Shelf backdrop shadow.
		ctx.fillStyle = "#cfd4cf";
		ctx.fillRect(x + 20, ry + 42, w - 40, 6);
		for (let col = 0; col < 7; col++) {
			const cx = x + 24 + col * 30;
			const tall = (row + col) % 2 === 0;
			const ch = tall ? 40 : 28;
			ctx.fillStyle = cans[(row * 5 + col) % cans.length]!;
			ctx.fillRect(cx + 3, ry + 42 - ch, 20, ch);
			ctx.fillStyle = "rgba(255,255,255,0.45)";
			ctx.fillRect(cx + 6, ry + 42 - ch + 5, 14, 7);
		}
		// Cold/Hot strip and round buttons.
		const hot = row === 2;
		ctx.fillStyle = hot ? "#b8443a" : "#2f6ea2";
		ctx.fillRect(x + 20, ry + 49, w - 40, 12);
		for (let col = 0; col < 7; col++) {
			ctx.fillStyle = "#2b3038";
			ctx.fillRect(x + 30 + col * 30, ry + 51, 14, 8);
		}
	}
	// Subtle diagonal glass glare.
	ctx.fillStyle = "rgba(255,255,255,0.16)";
	ctx.beginPath();
	ctx.moveTo(x + 42, y + 18);
	ctx.lineTo(x + 92, y + 18);
	ctx.lineTo(x + 28, y + 230);
	ctx.lineTo(x + 16, y + 230);
	ctx.closePath();
	ctx.fill();
	// Lower control panel: IC reader, coin slot, digital readout, pickup flap.
	ctx.fillStyle = "#2a313a";
	ctx.fillRect(x + 144, y + 248, 86, 52);
	ctx.fillStyle = "#2e6ca4";
	ctx.fillRect(x + 154, y + 258, 32, 32);
	ctx.fillStyle = "#14181d";
	ctx.fillRect(x + 194, y + 258, 28, 12);
	ctx.fillStyle = "#5ad07f";
	ctx.font = `bold 10px ${FONT}`;
	ctx.textAlign = "center";
	ctx.fillText("130", x + 208, y + 267);
	// Recessed pickup flap.
	ctx.fillStyle = "#23282f";
	ctx.fillRect(x + 22, y + 312, w - 44, 52);
	ctx.fillStyle = "#363d46";
	ctx.fillRect(x + 28, y + 318, w - 56, 40);
	ctx.fillStyle = "#1a1e24";
	ctx.fillRect(x + 28, y + 344, w - 56, 14);
}

function drawPoster(
	ctx: CanvasRenderingContext2D,
	variant: number,
	x: number,
	y: number,
) {
	const w = 256;
	const h = 192;
	if (variant === 0) {
		ctx.fillStyle = "#24344e";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#e3d6ad";
		ctx.beginPath();
		ctx.arc(x + 188, y + 54, 24, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#3f536e";
		ctx.beginPath();
		ctx.moveTo(x, y + 142);
		ctx.lineTo(x + 92, y + 72);
		ctx.lineTo(x + 178, y + 142);
		ctx.lineTo(x + 256, y + 96);
		ctx.lineTo(x + 256, y + 192);
		ctx.lineTo(x, y + 192);
		ctx.fill();
		ctx.fillStyle = "#e5e3dc";
		ctx.textAlign = "left";
		ctx.font = `bold 24px ${FONT}`;
		ctx.fillText("秋の小さな旅へ", x + 18, y + 162);
	} else if (variant === 1) {
		ctx.fillStyle = "#e2ddd2";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#b5433b";
		ctx.fillRect(x + 24, y + 26, 74, 110);
		ctx.fillStyle = "#2f6b74";
		ctx.beginPath();
		ctx.arc(x + 132, y + 98, 42, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#c89634";
		ctx.fillRect(x + 80, y + 40, 108, 16);
		ctx.fillStyle = INK;
		ctx.textAlign = "left";
		ctx.font = `bold 23px ${FONT}`;
		ctx.fillText("光と建築展", x + 24, y + 164);
		ctx.font = `600 12px ${FONT}`;
		ctx.fillText("LIGHT & FORM", x + 148, y + 164);
	} else if (variant === 2) {
		ctx.fillStyle = "#e1decb";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#52704b";
		ctx.fillRect(x, y, w / 2 - 8, h);
		ctx.fillStyle = "#c8b58f";
		ctx.beginPath();
		ctx.arc(x + 124, y + 86, 40, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#486540";
		ctx.beginPath();
		ctx.arc(x + 124, y + 86, 29, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = INK;
		ctx.textAlign = "center";
		ctx.font = `bold 22px ${FONT}`;
		ctx.fillText("ひと息、深呼吸。", x + w / 2, y + 164);
	} else {
		ctx.fillStyle = "#316d88";
		ctx.fillRect(x, y, w, h);
		ctx.fillStyle = "#d9c89d";
		ctx.beginPath();
		ctx.arc(x + 196, y + 52, 22, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillStyle = "#4f96a8";
		ctx.fillRect(x, y + 100, w, 92);
		ctx.fillStyle = "#dce5e7";
		ctx.fillRect(x, y + 114, w, 6);
		ctx.fillStyle = "#1f4d66";
		ctx.fillRect(x, y + 132, w, 60);
		ctx.fillStyle = "#e6e8e4";
		ctx.textAlign = "left";
		ctx.font = `bold 23px ${FONT}`;
		ctx.fillText("海へ、電車で。", x + 18, y + 158);
		ctx.font = `600 12px ${FONT}`;
		ctx.fillText("SEASIDE LINE", x + 18, y + 178);
	}
	// Slim aluminum border.
	ctx.strokeStyle = "#8a9299";
	ctx.lineWidth = 6;
	ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
}

/** Builds a shared 1024×1024 CanvasTexture containing Japanese station signage graphics. */
export function createStationSignAtlas(renderer: WebGLRenderer): Texture {
	if (typeof document === "undefined") {
		const tex = new DataTexture(
			new Uint8Array([220, 220, 215, 255]),
			1,
			1,
			RGBAFormat,
		);
		tex.needsUpdate = true;
		return tex;
	}
	const canvas = document.createElement("canvas");
	canvas.width = ATLAS_SIZE;
	canvas.height = ATLAS_SIZE;
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		const tex = new DataTexture(
			new Uint8Array([220, 220, 215, 255]),
			1,
			1,
			RGBAFormat,
		);
		tex.needsUpdate = true;
		return tex;
	}
	ctx.fillStyle = "#22272e";
	ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
	for (let i = 0; i < 4; i++) {
		const s = STATIONS[i]!;
		drawNameBoard(ctx, s, (i % 2) * 512, Math.floor(i / 2) * 160);
		drawPillarPlate(ctx, s, i * 128, 320);
		drawPoster(ctx, i, 512 + (i % 2) * 256, 640 + Math.floor(i / 2) * 192);
	}
	drawDepartureBoard(ctx, 512, 320);
	drawWayfinding(ctx, 512, 480);
	drawClockFace(ctx, 0, 640);
	drawVending(ctx, 256, 640);
	const texture = new CanvasTexture(canvas);
	texture.flipY = true;
	texture.wrapS = ClampToEdgeWrapping;
	texture.wrapT = ClampToEdgeWrapping;
	texture.minFilter = LinearMipmapLinearFilter;
	texture.magFilter = LinearFilter;
	texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
	texture.needsUpdate = true;
	return texture;
}

export const stationSignVertex = /* glsl */ `
attribute vec4 aAt;
attribute vec4 aSize;
attribute vec4 aLook;
attribute vec4 aGrid;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;
void main() {
	vec3 local = position * aSize.xyz;
	vec3 n = normalize(normal / aSize.xyz);
	float c = cos(aAt.w);
	float s = sin(aAt.w);
	local.xy = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
	n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	vLocal = local;
	vNormal = n;
	vWorld = world.xyz;
	vSize = aSize;
	vLook = aLook;
	vGrid = aGrid;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const stationSignFragment = /* glsl */ `
${common}
uniform sampler2D uAtlas;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vLook;
varying vec4 vGrid;

float segDist(vec2 p, vec2 a, vec2 b) {
	vec2 pa = p - a;
	vec2 ba = b - a;
	float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
	return length(pa - ba * h);
}

vec4 atlasRect(float type, float variant) {
	float v = floor(clamp(variant, 0.0, 3.0) + 0.5);
	if (type < 0.5) {
		float col = mod(v, 2.0);
		float row = floor(v / 2.0);
		return vec4(col * 512.0, row * 160.0, 512.0, 160.0);
	}
	if (type < 1.5) return vec4(v * 128.0, 320.0, 128.0, 320.0);
	if (type < 2.5) return vec4(512.0, 320.0, 512.0, 160.0);
	if (type < 3.5) return vec4(512.0, 480.0, 512.0, 160.0);
	if (type < 4.5) return vec4(0.0, 640.0, 256.0, 256.0);
	if (type < 5.5) return vec4(256.0, 640.0, 256.0, 384.0);
	float pc = mod(v, 2.0);
	float pr = floor(v / 2.0);
	return vec4(512.0 + pc * 256.0, 640.0 + pr * 192.0, 256.0, 192.0);
}

void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 1e-4);
	float sun = max(dot(n, uSunDir), 0.0) * uSunStrength;
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	vec3 light = ambient + uSunColour * sun * 0.65;
	vec3 housing = vLook.rgb * light;

	if (abs(n.z) < 0.5) {
		gl_FragColor = vec4(sunFogged(housing, dist, view), 1.0);
		return;
	}
	float type = floor(vGrid.x + 0.5);
	float variant = floor(vGrid.y + 0.5);
	float glow = vGrid.z;
	vec2 uv = vec2(vLocal.x / max(vSize.x, 0.01) + 0.5, vLocal.y / max(vSize.y, 0.01));
	if (n.z < 0.0) uv.x = 1.0 - uv.x;

	// Thin metallic bezel around rectangular signage; clock uses its own circular bezel.
	bool isClock = type > 3.5 && type < 4.5;
	bool isVending = type > 4.5 && type < 5.5;
	float bx = isClock ? 0.0 : isVending ? 0.0 : 0.016;
	float by = isClock ? 0.0 : isVending ? 0.0 : 0.032;
	if (uv.x < bx || uv.x > 1.0 - bx || uv.y < by || uv.y > 1.0 - by) {
		gl_FragColor = vec4(sunFogged(housing, dist, view), 1.0);
		return;
	}
	vec2 inner = (uv - vec2(bx, by)) / max(vec2(1.0 - 2.0 * bx, 1.0 - 2.0 * by), vec2(0.01));
	vec4 rect = atlasRect(type, variant);
	float pad = 1.0 / 1024.0;
	vec2 u0 = vec2(rect.x / 1024.0 + pad, 1.0 - (rect.y + rect.w) / 1024.0 + pad);
	vec2 u1 = vec2((rect.x + rect.z) / 1024.0 - pad, 1.0 - rect.y / 1024.0 - pad);
	vec3 tex = texture2D(uAtlas, mix(u0, u1, clamp(inner, 0.0, 1.0))).rgb;

	if (isClock) {
		vec2 cp = inner - 0.5;
		float secs = uClock + 9.0 * 60.0 + 10.0 * 3600.0;
		float minA = mod(secs / 3600.0, 1.0) * 6.2831853;
		float hrA = mod(secs / 43200.0, 1.0) * 6.2831853;
		float secA = mod(secs / 60.0, 1.0) * 6.2831853;
		float dHr = segDist(cp, vec2(0.0), vec2(sin(hrA), cos(hrA)) * 0.23);
		float dMin = segDist(cp, vec2(0.0), vec2(sin(minA), cos(minA)) * 0.34);
		float dSec = segDist(cp, -vec2(sin(secA), cos(secA)) * 0.06, vec2(sin(secA), cos(secA)) * 0.37);
		float hand = max(1.0 - smoothstep(0.014, 0.021, dHr), 1.0 - smoothstep(0.009, 0.015, dMin));
		tex = mix(tex, vec3(0.09, 0.1, 0.12), hand);
		tex = mix(tex, vec3(0.72, 0.18, 0.16), 1.0 - smoothstep(0.004, 0.008, dSec));
		tex = mix(tex, vec3(0.14, 0.15, 0.17), 1.0 - smoothstep(0.018, 0.026, length(cp)));
	}

	bool isLed = type > 1.5 && type < 2.5;
	vec3 col;
	if (isLed) {
		float luma = dot(tex, vec3(0.333));
		float emit = smoothstep(0.12, 0.35, luma);
		col = mix(tex * light * 0.85, tex * mix(0.88, 0.94, uNight), emit);
	} else {
		float litGlow = glow * (isVending ? step(0.38, inner.y) : 1.0);
		vec3 diffuse = tex * (ambient + uSunColour * sun * 0.55);
		vec3 backlit = tex * mix(0.34, 0.88, uNight) * litGlow;
		col = clamp(diffuse * (1.0 - 0.32 * litGlow * uNight) + backlit * 0.68, 0.0, 0.92);
	}
	gl_FragColor = vec4(sunFogged(col, dist, view), 1.0);
}
`;

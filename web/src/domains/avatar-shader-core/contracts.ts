/** Three-free contracts and neutral material classification for avatar shaders. */
export type AvatarShaderId = string;

export const DEFAULT_AVATAR_SHADER_ID = "standard" as const;

export type AvatarShaderOption = Readonly<{
	id: AvatarShaderId;
	label: string;
}>;

export type AvatarMaterialPart =
	"maid-skin" | "skin" | "skin-accent" | "eye" | "hair" | "detail";

const PART_DEFINES: Record<AvatarMaterialPart, string> = {
	"maid-skin": "AVATAR_PART_MAID_SKIN",
	skin: "AVATAR_PART_SKIN",
	"skin-accent": "AVATAR_PART_SKIN_ACCENT",
	eye: "AVATAR_PART_EYE",
	hair: "AVATAR_PART_HAIR",
	detail: "AVATAR_PART_DETAIL",
};

/** Material names belong to the bundled exports. */
export function classifyAvatarMaterial(
	name: string,
): AvatarMaterialPart | undefined {
	if (name === "skin" || name === "Porcelain • blush & rose")
		return "maid-skin";
	const label = name.replace(/^\d+[a-z]?(?:\.\d+)?  \|  /, "");
	if (
		/^(Porcelain • skin|skin|肌|Skin • painted|Ear$|Auricle  \|  soft cartilage)/.test(
			label,
		)
	)
		return "skin";
	if (
		/^(Inner corner|Lashes • |Lower lash • |Warm skin crease|Brows • |Oral cavity • |Lip( edge)? • |Tongue • )/.test(
			label,
		)
	)
		return "skin-accent";
	if (/^(Eyes • |Sclera • |Iris • |Pearl lights|Enamel • )/.test(label))
		return "eye";
	if (/^(Hair • |Bob • |Blush • feather|Milk tea • )/.test(label))
		return "hair";
	if (/^(Bow • binding|Dress • deep piping|Ecru • |Shoes • edge)/.test(label))
		return "detail";
	if (
		/^(rimskin|Dew • soft rose|Rosé • Smile|nail$|brow$|lashes_Velvet$|Brow \||Orbital  \|  lash line|Brows and lashes|Nails$|Mouth seam|Nares|Waterline|Warm fold)/.test(
			label,
		)
	)
		return "skin-accent";
	if (
		/^(deep_Iris|snow_Sclera|Eyes  \||snow$|ice$|Enamel  \|  internal arch|Sclera$|Slate iris|Catchlight)/.test(
			label,
		)
	)
		return "eye";
	if (
		/^(hair|tea|brown|Brushed hair|Groom|Underlayer  \|  espresso|Espresso → silver|Combed locks)|(_Lustre| • strand)$/.test(
			label,
		)
	)
		return "hair";
	if (
		/^(Seam • |seam$|Pressed seam|ink$|lace$|Edge piping|Top stitch|Seam shadow|Blind stitch)| • (rolled edge|woven edge|welt)$/.test(
			label,
		)
	)
		return "detail";
}

/**
 * The short strokes drawn over the blush, a mesh of their own. They are classified with the
 * hair; passes that draw the blush as lines across the cheek hide them (`AVATAR_BLUSH_STROKE`).
 */
export function isBlushStroke(materialName: string): boolean {
	return materialName.startsWith("Blush • feather");
}

export function avatarPartDefine(part: AvatarMaterialPart): string {
	return PART_DEFINES[part];
}

export type FootShadowParams = Readonly<{
	rx: number;
	ry: number;
	x: number;
	feet: number;
	bgColor: string | null;
	strength: number;
	backdropScale?: number;
}>;

export function bgLuminance(color: string | null): number {
	if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return 0.1;
	const r = Number.parseInt(color.slice(1, 3), 16) / 255;
	const g = Number.parseInt(color.slice(3, 5), 16) / 255;
	const b = Number.parseInt(color.slice(5, 7), 16) / 255;
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function rgbaHex(rgb: string, alpha: number): string {
	const byte = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
		.toString(16)
		.padStart(2, "0");
	return `#${rgb}${byte}`;
}

export function footShadowStrength(bgColor: string | null): number {
	const lum = bgLuminance(bgColor);
	return bgColor ? 1 - 0.42 * Math.max(0, lum - 0.2) : 1;
}

export function buildDefaultFootShadow({
	rx,
	ry,
	x,
	feet,
	strength,
}: FootShadowParams): string {
	const inner = rgbaHex("060711", 0.502 * strength);
	const mid = rgbaHex("060711", 0.251 * strength);
	return `radial-gradient(ellipse ${rx}% ${ry}% at ${x}% ${feet}%, ${inner}, ${mid} 45%, transparent)`;
}

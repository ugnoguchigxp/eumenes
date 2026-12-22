/** A colour as the screen shows it, each channel from 0 to 1. */
export type Rgb = readonly [number, number, number];

const greyShare = 0.4;
const calmed = (channel: number) => channel * (1 - greyShare) + 0.5 * greyShare;

/** A colour made calm: what is drawn behind a figure is mixed with grey. */
export function calm(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	const channel = (shift: number) => calmed(((value >> shift) & 255) / 255);
	return [channel(16), channel(8), channel(0)];
}

/** A calm colour from its hue in degrees (any number), how strong it is and how light. */
export function tone(hue: number, strength: number, light: number): Rgb {
	const turn = (((hue % 360) + 360) % 360) / 60;
	const chroma = (1 - Math.abs(2 * light - 1)) * strength;
	const second = chroma * (1 - Math.abs((turn % 2) - 1));
	const [r, g, b] = [
		[chroma, second, 0],
		[second, chroma, 0],
		[0, chroma, second],
		[0, second, chroma],
		[second, 0, chroma],
		[chroma, 0, second],
	][Math.min(5, Math.floor(turn))]!;
	const base = light - chroma / 2;
	return [calmed(r! + base), calmed(g! + base), calmed(b! + base)];
}

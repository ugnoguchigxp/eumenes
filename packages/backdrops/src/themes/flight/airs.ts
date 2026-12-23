import type { Program } from "../../parts/backdrop-gl";
import type { Air } from "../../parts/sky/air";
import type { FlightCountry } from "./environment";
import type { Frame } from "./frame";

/**
 * Each country's air: what its sky is worked out for (../../parts/sky), how far one sees through the haze
 * low down and how fast it thins upwards, how strong the sun, the heat's shimmer, and the
 * picture's exposure and warmth.
 */
type CountryAir = {
	sky: Air;
	visibility: number;
	thins: number;
	from: number;
	sun: number;
	heat: number;
	exposure: number;
	grade: [number, number, number];
};
export const airs: Record<FlightCountry, CountryAir> = {
	// Thin, clean air, high over the haze.
	clouds: {
		sky: {
			mie: 1.2e-6,
			mieHeight: 1200,
			mieAbsorb: [1e-7, 1e-7, 1e-7],
			g: 0.8,
			ozone: 1,
			ground: [0.6, 0.6, 0.6],
			eye: 3000,
		},
		visibility: 30000,
		thins: 1800,
		from: -600,
		sun: 1,
		heat: 0,
		exposure: 1.05,
		grade: [1, 1, 1],
	},
	// Clean, with a little salt low down.
	ocean: {
		sky: {
			mie: 2e-6,
			mieHeight: 900,
			mieAbsorb: [1e-7, 1e-7, 1e-7],
			g: 0.8,
			ozone: 1,
			ground: [0.06, 0.08, 0.1],
			eye: 30,
		},
		visibility: 26000,
		thins: 900,
		from: 0,
		sun: 1,
		heat: 0,
		exposure: 1.1,
		grade: [1, 1, 1],
	},
	// Dust, which takes some of the blue, under a deep sky.
	desert: {
		sky: {
			mie: 1.2e-5,
			mieHeight: 2000,
			mieAbsorb: [0.3e-6, 0.55e-6, 1.2e-6],
			g: 0.76,
			ozone: 1,
			ground: [0.45, 0.36, 0.25],
			eye: 60,
		},
		visibility: 14000,
		thins: 650,
		from: 0,
		sun: 1.25,
		heat: 1,
		exposure: 0.92,
		grade: [1.05, 1, 0.94],
	},
	// Clean and cold, over a white land.
	glacier: {
		sky: {
			mie: 3e-6,
			mieHeight: 1500,
			mieAbsorb: [1e-7, 1e-7, 1e-7],
			g: 0.8,
			ozone: 1,
			ground: [0.75, 0.78, 0.8],
			eye: 300,
		},
		visibility: 15000,
		thins: 1500,
		from: -300,
		sun: 0.85,
		heat: 0,
		exposure: 1,
		grade: [0.92, 1, 1.09],
	},
	// Fine ash and smoke, which dim it and take a little of the blue.
	volcano: {
		sky: {
			mie: 5e-6,
			mieHeight: 1800,
			mieAbsorb: [0.5e-6, 0.6e-6, 0.8e-6],
			g: 0.76,
			ozone: 1,
			ground: [0.09, 0.085, 0.08],
			eye: 300,
		},
		visibility: 32000,
		thins: 1100,
		from: 0,
		sun: 0.95,
		heat: 0,
		exposure: 1.12,
		grade: [1, 1, 1],
	},
};
/** The texture unit the sky's map is on, for every program that takes its colour: the last of the sixteen, clear of the dunes' (up to 14). */
export const SKY_UNIT = 15;

export const airUniforms = [
	"uSunDir",
	"uSunColour",
	"uSunStrength",
	"uGlint",
	"uSkyAmbient",
	"uGroundAmbient",
	"uNight",
	"uFog",
	"uSkyMap",
] as const;

/** The sky's colours come for the screen; the drawing works in linear light. */
export const linear = (c: readonly number[]) =>
	c.map((v) => Math.max(0, v) ** 2.2) as [number, number, number];

/** The country's light and haze, for a program that draws in them; `skyMap`: the sky's colours all round. */
export function setAir(
	gl: WebGL2RenderingContext,
	at: Program["at"],
	skyMap: WebGLTexture | null,
	{ land, light, sunDir }: Pick<Frame, "land" | "light" | "sunDir">,
) {
	const own = airs[land];
	gl.uniform3fv(at.uSunDir!, sunDir);
	gl.uniform3fv(at.uSunColour!, linear(light.sunColour));
	gl.uniform1f(at.uSunStrength!, light.sunStrength * own.sun);
	gl.uniform1f(at.uGlint!, light.glint);
	gl.uniform3fv(at.uSkyAmbient!, linear(light.skyAmbient));
	gl.uniform3fv(at.uGroundAmbient!, linear(light.groundAmbient));
	gl.uniform1f(at.uNight!, light.night);
	gl.uniform3f(at.uFog!, 1 / own.visibility, 1 / own.thins, own.from);
	gl.activeTexture(gl.TEXTURE0 + SKY_UNIT);
	gl.bindTexture(gl.TEXTURE_2D, skyMap);
	gl.uniform1i(at.uSkyMap ?? null, SKY_UNIT);
	gl.activeTexture(gl.TEXTURE0);
}

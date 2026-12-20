import type { Camera, Vector3 } from "three";
import { searchlights } from "./water";
import { poseAt, type Dive } from "./journey";
import { mixSeed, random } from "./noise";
import type { backgroundLayer, Shared, speckLayer } from "./scene-layers";
import type { Lamp, Source } from "./sights";
import type { Optics } from "./water";

/** What each frame tells the shaders: the eye and the light, the sky behind, the specks. */

type Back = ReturnType<typeof backgroundLayer>["backUniforms"];
type Specks = ReturnType<typeof speckLayer>["speckUniforms"];

/** The eye, the way it looks, and the light and water at its depth. */
export function setLight(
	shared: Shared,
	eye: Vector3,
	forward: Vector3,
	right: Vector3,
	time: number,
	optics: Optics,
) {
	shared.uEye.value.copy(eye);
	shared.uForward.value.copy(forward);
	shared.uRight.value.copy(right);
	shared.uTime.value = time;
	shared.uWater.value.setRGB(...optics.water);
	shared.uSun.value.setRGB(...optics.sun);
	shared.uAmbient.value.setRGB(...optics.ambient);
	shared.uAbsorb.value.set(...optics.absorb);
	shared.uVisibility.value = optics.visibility;
	shared.uLamps.value = optics.lamps;
	searchlights(
		time,
		[forward.x, forward.y, forward.z],
		[right.x, right.y, right.z],
	).forEach((spot, i) => shared.uSpots.value[i]!.set(...spot));
	shared.uCaustics.value = optics.caustics;
	shared.uSunDir.value.set(...optics.sky.sun).normalize();
}

/** The sight's own lights, up to four. */
export function setLamps(shared: Shared, lamps: readonly Lamp[]) {
	for (let i = 0; i < 4; i++) {
		const lamp = lamps[i];
		shared.uLights.value[i]!.set(
			lamp?.at[0] ?? 0,
			lamp?.at[1] ?? 0,
			lamp?.at[2] ?? 0,
			lamp ? lamp.reach : 0,
		);
		shared.uLightColours.value[i]!.set(...(lamp?.colour ?? [0, 0, 0]));
	}
}

/**
 * The water or the sea and sky behind everything; afloat, the open ocean, now and then a
 * stretch of land far off with sea birds near it, and a whale's spout, each placed from the
 * dive's number.
 */
export function setBackground(
	backUniforms: Back,
	camera: Camera,
	optics: Optics,
	at: {
		air: boolean;
		depth: number;
		height: number;
		dive: Dive;
	},
) {
	const sky = optics.sky;
	backUniforms.uInverse.value.multiplyMatrices(
		camera.matrixWorld,
		camera.projectionMatrixInverse,
	);
	backUniforms.uAir.value = at.air ? 1 : 0;
	backUniforms.uUp.value.setRGB(...optics.up);
	backUniforms.uBelow.value.setRGB(...optics.below);
	backUniforms.uSurface.value = optics.surface;
	backUniforms.uShafts.value = optics.shafts;
	backUniforms.uDepth.value = at.depth;
	backUniforms.uSkyTop.value.setRGB(...sky.skyTop);
	backUniforms.uHorizon.value.setRGB(...sky.horizon);
	backUniforms.uSunColour.value.setRGB(...sky.sunColour);
	backUniforms.uSunStrength.value = sky.sunStrength;
	backUniforms.uNight.value = sky.night;
	backUniforms.uSeaHeight.value = Math.max(0.2, at.height);
	const next = random(mixSeed(at.dive.seed, 4242));
	// The way the boat looks as it comes up: what is out there stays put as the view turns.
	const up = poseAt(at.dive, at.dive.breach);
	const ahead = up.heading + up.look;
	// Land comes into sight on few surfacings: this is the open ocean over the deep.
	const land = landAfloat(next);
	const island = ahead + (next() - 0.5) * 1.4;
	backUniforms.uIsland.value.set(
		island,
		next() * 40,
		land.lighthouse ? 1 : 0,
		land.reach,
	);
	const surfaceStart = at.dive.breach + 6;
	const whale = at.dive.encounters.some((e) => e.kind === "whale");
	const puff = surfaceStart + 8 + next() * 30;
	backUniforms.uSpout.value.set(
		ahead + (next() - 0.5) * 0.9,
		0,
		puff,
		whale || next() < 0.4 ? 1 : 0,
	);
	// The birds keep near the land.
	backUniforms.uBirds.value.set(island + (next() - 0.5) * 0.1, 0, 0, 0);
}

/** How often land is in sight on coming up, and how much of the horizon it takes. */
export const LAND_SHARE = 0.15;
/**
 * Whether land shows on this surfacing: half the width of the one stretch of it on the
 * horizon, in radians (0: open sea all round), and whether it has a lighthouse.
 */
export function landAfloat(next: () => number) {
	if (next() >= LAND_SHARE) return { reach: 0, lighthouse: false };
	return { reach: 0.15 + next() * 0.25, lighthouse: next() < 0.45 };
}

/** Snow, glow and plankton by depth, and the smoke and bubbles of the sight's sources. */
export function setSpecks(
	speckUniforms: Specks,
	optics: Optics,
	sources: readonly Source[],
	near: boolean,
) {
	speckUniforms.uSnow.value = optics.snow;
	speckUniforms.uGlow.value = optics.glow;
	speckUniforms.uPlankton.value = optics.plankton;
	for (let i = 0; i < 4; i++) {
		const source = sources[i];
		speckUniforms.uSources.value[i]!.set(
			source?.at[0] ?? 0,
			source?.at[1] ?? 0,
			source?.at[2] ?? 0,
			source && near ? (source.kind === "bubbles" ? 1 : 2) : 0,
		);
		speckUniforms.uSpread.value[i] = source?.spread ?? 0;
	}
}

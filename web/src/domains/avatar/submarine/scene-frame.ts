import { Vector3, type Camera } from "three";
import type { Dive } from "./dive";
import { poseAt } from "./journey";
import { mixSeed, random } from "./noise";
import type { backgroundLayer, Shared, speckLayer } from "./scene-layers";
import type { Lamp, Source } from "./sights";
import { seesThrough } from "./optics/kinds";
import { lampRig } from "./optics/lamps";
import type { Optics } from "./optics/optics";

/** What each frame tells the shaders: the eye and the light, the sky behind, the specks. */

type Back = ReturnType<typeof backgroundLayer>["backUniforms"];
type Specks = ReturnType<typeof speckLayer>["speckUniforms"];

const at = new Vector3();
/** The eye, the way it looks, and the light and water at its depth. */
export function setLight(
	shared: Shared,
	camera: Camera,
	forward: Vector3,
	right: Vector3,
	time: number,
	optics: Optics,
) {
	const { kind } = optics;
	shared.uEye.value.copy(camera.position);
	shared.uForward.value.copy(forward);
	shared.uRight.value.copy(right);
	shared.uTime.value = time;
	shared.uSunLight.value.set(...optics.sunLight);
	shared.uFloorLight.value.set(...optics.floorLight);
	shared.uSunWater.value.set(...optics.sunWater);
	shared.uScatter.value.set(...kind.scatter);
	shared.uSees.value.set(...seesThrough(kind));
	shared.uSinks.value.set(...kind.sinks);
	shared.uVeil.value = optics.veil;
	shared.uSilhouette.value.set(...optics.silhouette);
	shared.uShadows.value = optics.shadows;
	shared.uLamps.value = optics.lamps;
	lampRig(optics.lamps, time).forEach((lamp, i) => {
		// The camera looks along its own -z.
		at.set(lamp.at[0], lamp.at[1], -lamp.at[2]);
		shared.uLampAt.value[i]!.copy(at).applyMatrix4(camera.matrixWorld);
		at.set(lamp.aim[0], lamp.aim[1], -lamp.aim[2]);
		shared.uLampAim.value[i]!.copy(at).transformDirection(camera.matrixWorld);
		shared.uLampColour.value[i]!.set(...lamp.colour);
		shared.uLampShape.value[i]!.set(...lamp.cone, lamp.reach);
	});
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
		// From how it looks on the screen to an amount of light.
		const [r, g, b] = lamp?.colour ?? [0, 0, 0];
		shared.uLightColours.value[i]!.set(
			r ** 2.2,
			g ** 2.2,
			b ** 2.2,
		).multiplyScalar(2);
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
		dive: Dive;
	},
) {
	const sky = optics.sky;
	backUniforms.uInverse.value.multiplyMatrices(
		camera.matrixWorld,
		camera.projectionMatrixInverse,
	);
	backUniforms.uAir.value = at.air ? 1 : 0;
	backUniforms.uSeen.value.set(...optics.seen);
	backUniforms.uSunDir.value.set(...sky.sun).normalize();
	backUniforms.uDepth.value = at.depth;
	backUniforms.uGlint.value = sky.glint;
	backUniforms.uHorizon.value.setRGB(...sky.horizon);
	backUniforms.uSunColour.value.setRGB(...sky.sunColour);
	backUniforms.uSunStrength.value = sky.sunStrength;
	backUniforms.uNight.value = sky.night;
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

/** Snow, glow and plankton by depth, and the smoke of the sight's sources. */
export function setSpecks(
	speckUniforms: Specks,
	optics: Optics,
	sources: readonly Source[],
	near: boolean,
) {
	speckUniforms.uSnow.value = optics.snow;
	speckUniforms.uGlow.value = optics.glow;
	speckUniforms.uPlankton.value = optics.plankton;
	const smoking = sources.filter(({ kind }) => kind === "smoke");
	for (let i = 0; i < 4; i++) {
		const source = smoking[i];
		speckUniforms.uSources.value[i]!.set(
			source?.at[0] ?? 0,
			source?.at[1] ?? 0,
			source?.at[2] ?? 0,
			source && near ? 1 : 0,
		);
	}
}

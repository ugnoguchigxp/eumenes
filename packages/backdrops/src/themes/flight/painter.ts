import type { Program } from "../../parts/backdrop-gl";
import { cloudUniforms, type Clouds } from "../../parts/clouds/march";
import type { CloudLayer } from "../../parts/clouds/volume";
import { duneUniforms } from "../../parts/dunes";
import { rangeUniforms } from "../../parts/mountains";
import { TILE } from "../../parts/noise";
import { setSky, type createDome } from "../../parts/sky/dome";
import type { createStars } from "../../parts/sky/stars";
import {
	lavaUniforms,
	type createCraterFire,
	type createFountains,
} from "../../parts/volcano";
import {
	waterKinds,
	waterUniforms,
	type createWaters,
} from "../../parts/waters";
import { SKY_UNIT, airUniforms, setAir } from "./airs";
import { birdUniforms, type createFlightBirds } from "./birds";
import { cloudLayers } from "./cloud-layers";
import type { FlightPose } from "./course";
import type { Frame } from "./frame";
import type { HeightMap } from "./height-map";
import { ICE_HIGH, PATCH, type createIceMesh } from "./ice-mesh";
import { PALMS_SEEN, SHADED, type createPalms } from "./palms";
import type { Pictures } from "./pictures";
import type { Programs } from "./programs";
import type { Rings } from "./rings";
import type { Standing } from "./standing";
import { FAR, VIEW, outOfSight } from "./view";

export const groundUniforms = [
	"uViewProj",
	"uCam",
	"uRing",
	"uPatch",
	"uInner",
	"uFar",
	"uNoiseTile",
	"uTime",
	"uHeight",
	"uMapCentre",
	"uMapShift",
	"uMirror",
	"uWater",
	"uReflection",
	...rangeUniforms,
	...duneUniforms,
	...lavaUniforms,
	"uOases",
	"uShade",
	"uShadeAt",
	"uGroveAt",
	...waterUniforms,
	...airUniforms,
	...cloudUniforms,
] as const;

/** Which clouds stand over the country, and where the flight is in them. */
export const cloudsOf = (layer: CloudLayer, { tile, drift }: FlightPose) => ({
	layer,
	origin: [tile[0] * TILE, tile[1] * TILE] as const,
	drift,
});

type Parts = {
	programs: Programs;
	sky: Program;
	dome: ReturnType<typeof createDome>;
	stars: ReturnType<typeof createStars>;
	clouds: Clouds;
	waters: ReturnType<typeof createWaters>;
	standing: Standing;
	rings: Rings;
	ice: ReturnType<typeof createIceMesh>;
	palms: ReturnType<typeof createPalms>;
	birds: ReturnType<typeof createFlightBirds>;
	fountains: ReturnType<typeof createFountains>;
	craterFire: ReturnType<typeof createCraterFire>;
	heights: HeightMap;
	pictures: Pictures;
	empty: WebGLVertexArrayObject | null;
};

/** Draws the land and what is on it, then the sky behind. */
export function createPainter(gl: WebGL2RenderingContext, parts: Parts) {
	const { programs, sky, dome, stars, clouds, waters, standing } = parts;
	const { rings, ice, palms, birds, fountains, craterFire } = parts;
	const { heights, pictures, empty } = parts;

	/** What every program that draws in the land takes. */
	function place(at: Program["at"], frame: Frame, mirror: boolean) {
		const { land, pose, map, water } = frame;
		setAir(gl, at, dome.map, frame);
		const layer = cloudLayers[land];
		if (layer) clouds.set(at, cloudsOf(layer, pose));
		gl.uniformMatrix4fv(at.uViewProj!, false, frame.view.viewProj);
		gl.uniform3f(at.uCam!, pose.x, pose.y, pose.z);
		gl.uniform1f(at.uFar!, FAR);
		gl.uniform2i(at.uNoiseTile!, pose.tile[0], pose.tile[1]);
		gl.uniform2fv(at.uMapCentre!, map.centre);
		gl.uniform2fv(at.uMapShift!, map.shift);
		gl.uniform1f(at.uMirror!, mirror ? 1 : 0);
		gl.uniform1f(at.uWater!, water ?? -1e5);
		gl.activeTexture(gl.TEXTURE3);
		gl.bindTexture(gl.TEXTURE_2D, heights.texture);
		gl.uniform1i(at.uHeight!, 3);
	}

	function paintIce(frame: Frame, water: number, mirror: boolean) {
		const { pose, view } = frame;
		const { program, at } = programs.of("ice", groundUniforms);
		gl.useProgram(program);
		place(at, frame, mirror);
		gl.disable(gl.CULL_FACE);
		const top = mirror ? water + 10 : water + ICE_HIGH;
		const foot = mirror ? water - ICE_HIGH : water - 10;
		ice.draw(
			(x, z) =>
				!outOfSight(
					view.viewProj,
					x - pose.x,
					x + PATCH - pose.x,
					foot - pose.y,
					top - pose.y,
					z - pose.z,
					z + PATCH - pose.z,
				),
			(x, z) => gl.uniform2f(at.uPatch!, x, z),
		);
		gl.enable(gl.CULL_FACE);
	}

	function paintGround(frame: Frame, mirror: boolean) {
		const { land, pose, seconds, oasis, toOasis } = frame;
		const { program, at } = frame.ground;
		gl.useProgram(program);
		place(at, frame, mirror);
		standing.set(at, land, pose);
		if (land === "desert") {
			waters.set(at, waterKinds.pond, 4, 11);
			gl.activeTexture(gl.TEXTURE13);
			gl.bindTexture(gl.TEXTURE_2D, palms.shade);
			gl.uniform1i(at.uShade!, 13);
			gl.uniform3f(
				at.uShadeAt!,
				(oasis?.x ?? 0) - pose.tile[0] * TILE,
				(oasis?.z ?? 0) - pose.tile[1] * TILE,
				Math.min(1, Math.max(0, (SHADED - toOasis) / 800)),
			);
		}
		if (at.uTime) gl.uniform1f(at.uTime, seconds);
		if (land === "ocean") waters.set(at, waterKinds.sea, 4, 11);
		if (land === "clouds") waters.set(at, waterKinds.pond, 4, 11);
		if (land === "glacier") waters.set(at, waterKinds.fjord, 5, 11);
		if (at.uReflection) {
			gl.activeTexture(gl.TEXTURE4);
			gl.bindTexture(gl.TEXTURE_2D, mirror ? null : pictures.reflection);
			gl.uniform1i(at.uReflection, 4);
		}
		gl.activeTexture(gl.TEXTURE0);
		rings.draw(
			at,
			land,
			pose,
			frame.view.viewProj,
			mirror ? frame.water : undefined,
		);
	}

	/** The sky, only where no ground was drawn. */
	function paintSky(frame: Frame, mirror: boolean) {
		const { heaven, view, seconds, still } = frame;
		gl.depthMask(false);
		gl.useProgram(sky.program);
		setSky(gl, sky.at, dome.dome, heaven, SKY_UNIT);
		gl.uniformMatrix4fv(
			sky.at.uSkyRay!,
			false,
			mirror ? view.mirrorRay : view.skyRay,
		);
		gl.bindVertexArray(empty);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		// (Ruffled water shows no stars. Past the clouds, their own pass hides them.)
		if (!mirror)
			stars.draw(view.viewProj, pictures.height, heaven, seconds, still);
		gl.depthMask(true);
	}

	/** The ground and the sky; mirrored, as seen in the water, coarser and smaller. */
	return function paint(frame: Frame, mirror: boolean) {
		const { pose, water, oasis, toOasis } = frame;
		gl.enable(gl.DEPTH_TEST);
		gl.depthFunc(gl.LEQUAL);
		gl.depthMask(true);
		gl.enable(gl.CULL_FACE);
		gl.cullFace(mirror ? gl.FRONT : gl.BACK);
		gl.frontFace(gl.CCW);
		gl.clearColor(0, 0, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		// The ice first: it hides much of the ground, which then need not be coloured.
		if (frame.land === "glacier") paintIce(frame, water!, mirror);
		paintGround(frame, mirror);
		gl.disable(gl.CULL_FACE);
		if (oasis && toOasis < PALMS_SEEN) {
			const { program, at } = programs.of("palms", groundUniforms);
			gl.useProgram(program);
			place(at, frame, mirror);
			gl.uniform2f(
				at.uGroveAt!,
				oasis.x - pose.tile[0] * TILE,
				oasis.z - pose.tile[1] * TILE,
			);
			palms.draw(toOasis);
		}
		if (birds.about && !mirror) {
			const { program, at } = programs.of("birds", [
				...groundUniforms,
				...birdUniforms,
			]);
			gl.useProgram(program);
			place(at, frame, mirror);
			birds.draw(at);
		}
		paintSky(frame, mirror);
		if (frame.land === "volcano") craterFire.draw();
		const burning = frame.vents.filter(({ stage }) => stage === "erupting");
		if (burning.length)
			fountains.draw(burning, {
				viewProj: frame.view.viewProj,
				eye: [pose.x, pose.y, pose.z],
				seconds: frame.seconds,
				metre: pictures.height / 2 / Math.tan(VIEW / 2),
			});
	};
}

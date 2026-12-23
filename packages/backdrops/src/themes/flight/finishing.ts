import { finish, start } from "../../parts/backdrop-gl";
import type { Clouds } from "../../parts/clouds/march";
import { fullVertex } from "../../parts/clouds/volume";
import { TILE } from "../../parts/noise";
import type { Vision } from "../../parts/vision/kinds";
import { airs, linear } from "./airs";
import { cloudLayers } from "./cloud-layers";
import type { FlightCountry } from "./environment";
import type { Frame } from "./frame";
import { ocean } from "./ground";
import type { Pictures } from "./pictures";
import { brightFragment, kawaseFragment, postFragment } from "./shaders";
import { opened } from "./sun";
import { VIEW } from "./view";
import { createFlightVision } from "./vision";

/**
 * How far above the eye the clouds' near side is painted in a vision, metres: never so near that all
 * of it is one flat sheet before the eye. Cubes keep their places in the world, so for them it may
 * come nearer, and where it would not do it moves by steps of four cubes, and not with the eye.
 */
export function deckFrom(
	eye: number,
	side: number,
	above: boolean,
	vision: Vision,
) {
	const least = vision === "voxel" ? 24 : 80;
	const way = above ? -1 : 1;
	if ((side - eye) * way >= least) return side - eye;
	if (vision !== "voxel") return least * way;
	const step = 64;
	return Math.ceil((eye * way + least) / step) * step * way - eye;
}

/**
 * The smallest cubes, as powers of two: sixteen metres, of which the flight goes on by a sixth from
 * one picture to the next. Of smaller ones the seams would leap by half a cube and more, and flicker.
 * Over the sea and the dunes it flies too low for those, a dozen metres above them.
 */
const leastCubes: Record<FlightCountry, number> = {
	clouds: 4,
	ocean: 3,
	desert: 2,
	glacier: 4,
	volcano: 4,
};

/** Whether anything hangs in the country's air: clouds, or the craters' smoke, which is drawn as they are. */
const clouded = (land: FlightCountry) =>
	cloudLayers[land] !== undefined || land === "volcano";

/** The last passes: the glow, then all of it put together and brought to the screen's range, or painted anew in a vision. */
export function createFinishing(gl: WebGL2RenderingContext, clouds: Clouds) {
	const bright = finish(gl, start(gl, fullVertex, brightFragment), [
		"uScene",
		"uClouds",
		"uClouded",
	]);
	const visions = createFlightVision(gl);
	const kawase = finish(gl, start(gl, fullVertex, kawaseFragment), ["uSource"]);
	const post = finish(gl, start(gl, fullVertex, postFragment), [
		"uScene",
		"uClouds",
		"uGlow1",
		"uGlow2",
		"uGlow3",
		"uClouded",
		"uSkyRay",
		"uLamp",
		"uGlare",
		"uLampAt",
		"uHeat",
		"uTime",
		"uExposure",
		"uGrade",
	]);

	/** The first glow softened into the smaller ones. */
	function soften(glows: Pictures["glows"]) {
		gl.useProgram(kawase.program);
		gl.uniform1i(kawase.at.uSource!, 0);
		for (let i = 1; i < glows.length; i++) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, glows[i]!.frame);
			gl.viewport(0, 0, glows[i]!.width, glows[i]!.height);
			gl.bindTexture(gl.TEXTURE_2D, glows[i - 1]!.texture);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		}
	}

	function paintVision(
		vision: Exclude<Vision, "none">,
		{ land, pose, light, view, still, seconds }: Frame,
		{ scene, glows, width, height }: Pictures,
		pixels: number,
	) {
		const layer = cloudLayers[land];
		const above = layer ? pose.y > (layer.base + layer.top) / 2 : false;
		visions.paint(
			vision,
			{
				scene,
				clouds: clouds.texture,
				clouded: clouded(land),
				deck: layer
					? deckFrom(pose.y, above ? layer.top : layer.base, above, vision)
					: 0,
				sea:
					land === "ocean" && vision === "voxel" ? ocean.surface - pose.y : 0,
				molten: land === "volcano",
				skyRay: view.skyRay,
				eye: [
					pose.tile[0] * TILE + pose.x,
					pose.y,
					pose.tile[1] * TILE + pose.z,
				],
				ahead: view.forward,
				angle: VIEW,
				exposure: airs[land].exposure * opened(light),
				grade: airs[land].grade,
				clock: still ? 0 : seconds,
				width,
				height,
				pixels,
				leastCube: leastCubes[land],
			},
			(from) => {
				gl.bindFramebuffer(gl.FRAMEBUFFER, glows[0]!.frame);
				gl.viewport(0, 0, glows[0]!.width, glows[0]!.height);
				gl.useProgram(kawase.program);
				gl.uniform1i(kawase.at.uSource!, 0);
				gl.bindTexture(gl.TEXTURE_2D, from);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				soften(glows);
				return [glows[1]!.texture, glows[2]!.texture];
			},
		);
	}

	/** The sun in the picture, or once it is down the moon: its direction through the projection. */
	function setLamp({ land, light, heaven, view: { viewProj } }: Frame) {
		const bySun = heaven.sunDisc[0] > 0;
		const lamp = bySun ? heaven.sun : heaven.moon;
		const glare = bySun
			? light.sunStrength * airs[land].sun * light.glint
			: 0.05 * light.sunStrength * heaven.moonShows;
		gl.uniform3fv(post.at.uLamp!, lamp);
		gl.uniform3fv(
			post.at.uGlare!,
			linear(light.sunColour).map((c) => c * glare),
		);
		const [sx, sy, sz] = lamp;
		const cw = viewProj[3]! * sx + viewProj[7]! * sy + viewProj[11]! * sz;
		const cx = viewProj[0]! * sx + viewProj[4]! * sy + viewProj[8]! * sz;
		const cy = viewProj[1]! * sx + viewProj[5]! * sy + viewProj[9]! * sz;
		gl.uniform3f(
			post.at.uLampAt!,
			cw > 0 ? (cx / cw) * 0.5 + 0.5 : 0,
			cw > 0 ? (cy / cw) * 0.5 + 0.5 : 0,
			cw > 0 && sy > -0.02 ? 1 : 0,
		);
	}

	function paintPlain(frame: Frame, { scene, glows, width, height }: Pictures) {
		const { land, light, sunDir, seconds } = frame;
		const own = airs[land];
		const hung = clouded(land) ? 1 : 0;
		// The glow.
		gl.bindFramebuffer(gl.FRAMEBUFFER, glows[0]!.frame);
		gl.viewport(0, 0, glows[0]!.width, glows[0]!.height);
		gl.useProgram(bright.program);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, clouds.texture);
		gl.uniform1i(bright.at.uClouds!, 1);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, scene);
		gl.uniform1i(bright.at.uScene!, 0);
		gl.uniform1i(bright.at.uClouded!, hung);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		soften(glows);

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, width, height);
		gl.useProgram(post.program);
		glows.slice(1).forEach((glow, i) => {
			gl.activeTexture(gl.TEXTURE2 + i);
			gl.bindTexture(gl.TEXTURE_2D, glow.texture);
			gl.uniform1i(post.at[`uGlow${i + 1}`]!, 2 + i);
		});
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, scene);
		gl.uniform1i(post.at.uScene!, 0);
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, clouds.texture);
		gl.uniform1i(post.at.uClouds!, 1);
		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(post.at.uClouded!, hung);
		gl.uniformMatrix4fv(post.at.uSkyRay!, false, frame.view.skyRay);
		setLamp(frame);
		gl.uniform1f(
			post.at.uHeat!,
			own.heat * Math.max(0, Math.min(1, sunDir[1] * 3)) * (1 - light.night),
		);
		gl.uniform1f(post.at.uTime!, seconds);
		gl.uniform1f(post.at.uExposure!, own.exposure * opened(light));
		gl.uniform3fv(post.at.uGrade!, own.grade);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}
	return {
		/** `pixels`: device pixels per CSS pixel. */
		paint(frame: Frame, pictures: Pictures, asked: Vision, pixels: number) {
			const vision = visions.turnTo(asked, frame.still);
			if (vision === "none") paintPlain(frame, pictures);
			else paintVision(vision, frame, pictures, pixels);
			gl.bindVertexArray(null);
		},
		dispose() {
			visions.dispose();
			for (const { program } of [bright, kawase, post])
				gl.deleteProgram(program);
		},
	};
}

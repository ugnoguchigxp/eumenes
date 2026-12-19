import { build, createRandom, type Program } from "../backdrop-gl";
import { DEBRIS_FAR, DEBRIS_STRIDE } from "./debris";
import {
	debrisFragment,
	debrisVertex,
	screenVertex,
	starFragment,
	starVertex,
	systemFragment,
	tunnelFragment,
} from "./shaders";
import { createSkins, type Skin } from "./skins";
import { WORLD_COUNT, type World } from "./systems";
import { STAR_DEPTH, passing, place, type SpaceFrame } from "./voyage";

const STARS = 4200;
const FLOAT = Float32Array.BYTES_PER_ELEMENT;
/** x, y, depth, brightness and whether this is the streak's tail. */
const STAR_STRIDE = 5;
/** Half the height the viewer sees at distance 1 (a 60 degree view). */
const halfView = Math.tan((60 * Math.PI) / 360);
/** A piece of debris is drawn out by how far it moves in this many seconds. */
const shutter = 1 / 90;
const longestSmear = 1.6;
/** Shorter streaks than this are not drawn: the points already show them. */
const shortestStreak = 0.5;
const slots = Array.from({ length: WORLD_COUNT }, (_, i) => i);
const dark = [0, 0, 0];

/** Stars through the whole box, each twice: the head and the tail of its streak. */
function starPoints() {
	const random = createRandom(23);
	const points = new Float32Array(STARS * 2 * STAR_STRIDE);
	for (let i = 0; i < STARS; i++) {
		const x = (random() * 2 - 1) * STAR_DEPTH * 0.9;
		const y = (random() * 2 - 1) * STAR_DEPTH * 0.9;
		const depth = random() * STAR_DEPTH;
		const bright = random();
		for (let end = 0; end < 2; end++)
			points.set([x, y, depth, bright, end], (i * 2 + end) * STAR_STRIDE);
	}
	return points;
}

/**
 * One world's ground and, where people live, its towns' lights at night with their colour. The
 * lights' pictures take the units after the grounds'; a slot without one reads the blank picture.
 */
function bindPictures(
	gl: WebGLRenderingContext,
	at: Program["at"],
	slot: number,
	skin: Skin | undefined,
	world: World | undefined,
	blank: WebGLTexture | null,
) {
	gl.activeTexture(gl.TEXTURE0 + slot);
	gl.bindTexture(gl.TEXTURE_2D, skin?.texture ?? blank);
	gl.uniform1i(at[`skin${slot}`]!, slot);
	gl.activeTexture(gl.TEXTURE0 + WORLD_COUNT + slot);
	gl.bindTexture(gl.TEXTURE_2D, skin?.lamps ?? blank);
	gl.uniform1i(at[`lamps${slot}`]!, WORLD_COUNT + slot);
	gl.uniform3fv(
		at[`lamp${slot}`]!,
		(skin?.lamps && world?.towns?.light) || dark,
	);
}

function createScene(gl: WebGLRenderingContext) {
	const stars = build(
		gl,
		starVertex,
		starFragment,
		["star", "tail"],
		["travel", "streak", "warp", "pixels", "lens", "dotted"],
	);
	const system = build(
		gl,
		screenVertex,
		systemFragment,
		["corner"],
		[
			"aspect",
			"frame",
			"clock",
			"present",
			"hazeNear",
			"hazeFar",
			"hazeSeed",
			"sun",
			"sunColour",
			"sunSize",
			"sunExtra",
			"sunlight",
			"sight",
			"sightTurn",
			"sightNear",
			"sightFar",
			...slots.flatMap((i) =>
				[
					"globe",
					"form",
					"ring",
					"look",
					"air",
					"shell",
					"ember",
					"dust",
					"lamp",
					"skin",
					"lamps",
				].map((name) => `${name}${i}`),
			),
		],
	);
	const rock = build(
		gl,
		debrisVertex,
		debrisFragment,
		["corner"],
		["aspect", "spot", "along", "body", "soft", "tint", "shine"],
	);
	const tunnel = build(
		gl,
		screenVertex,
		tunnelFragment,
		["corner"],
		["aspect", "clock", "tunnel"],
	);
	const starBuffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
	gl.bufferData(gl.ARRAY_BUFFER, starPoints(), gl.STATIC_DRAW);
	const corners = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, corners);
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
		gl.STATIC_DRAW,
	);
	gl.disable(gl.DEPTH_TEST);
	gl.enable(gl.BLEND);
	gl.clearColor(0.008, 0.011, 0.022, 1);
	let pixels = 1;
	const placed = [0, 0, 0, 0];
	/** The star's light on what it falls on: white, half way to the star's own colour. */
	const sunlight = [1, 1, 1];
	const skins = createSkins(gl, corners);
	function drawStars(frame: SpaceFrame, aspect: number) {
		gl.useProgram(stars.program);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.uniform1f(stars.at.travel!, frame.travel);
		gl.uniform1f(stars.at.streak!, frame.streak);
		gl.uniform1f(stars.at.warp!, frame.warp);
		gl.uniform1f(stars.at.pixels!, pixels);
		gl.uniform2f(stars.at.lens!, 1 / (halfView * aspect), 1 / halfView);
		gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
		gl.enableVertexAttribArray(0);
		// The points are the heads alone: every second entry of the buffer.
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, STAR_STRIDE * 2 * FLOAT, 0);
		gl.disableVertexAttribArray(1);
		gl.vertexAttrib1f(1, 0);
		gl.uniform1f(stars.at.dotted!, 1);
		gl.drawArrays(gl.POINTS, 0, STARS);
		if (frame.streak < shortestStreak) return;
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, STAR_STRIDE * FLOAT, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(
			1,
			1,
			gl.FLOAT,
			false,
			STAR_STRIDE * FLOAT,
			4 * FLOAT,
		);
		gl.uniform1f(stars.at.dotted!, 0);
		gl.drawArrays(gl.LINES, 0, STARS * 2);
		gl.disableVertexAttribArray(1);
	}

	/** The whole area, for a picture worked out pixel by pixel. */
	function cover() {
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.bindBuffer(gl.ARRAY_BUFFER, corners);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	}

	function drawSystem(frame: SpaceFrame, aspect: number, height: number) {
		const { sun, haze, worlds } = frame.system;
		const scale = passing(frame);
		const present = Math.min(1, frame.arrival * 1.5) * (1 - frame.leaving);
		gl.useProgram(system.program);
		gl.uniform1f(system.at.aspect!, aspect);
		gl.uniform2f(system.at.frame!, aspect, height / 2);
		gl.uniform1f(system.at.clock!, frame.clock);
		gl.uniform1f(system.at.present!, present);
		gl.uniform3fv(system.at.hazeNear!, haze.near);
		gl.uniform3fv(system.at.hazeFar!, haze.far);
		gl.uniform4f(
			system.at.hazeSeed!,
			haze.seed[0],
			haze.seed[1],
			haze.seed[2],
			haze.amount,
		);
		gl.uniform3f(
			system.at.sun!,
			sun.x * aspect * scale,
			sun.y * scale,
			sun.depth,
		);
		gl.uniform4f(
			system.at.sunColour!,
			sun.colour[0],
			sun.colour[1],
			sun.colour[2],
			1,
		);
		// Arriving, the star grows out of the point ahead with its worlds.
		gl.uniform1f(system.at.sunSize!, sun.size * Math.min(2, scale));
		// What stands there: 0 a star, 1 a red dwarf, 2 a white dwarf, 3 a neutron star,
		// 4 a black hole; then its tilt, how fast its beams or disc turn, and its halo.
		const kindCode =
			sun.kind === "red-dwarf"
				? 1
				: sun.kind === "white-dwarf"
					? 2
					: sun.kind === "neutron-star"
						? 3
						: sun.kind === "black-hole"
							? 4
							: 0;
		gl.uniform4f(
			system.at.sunExtra!,
			kindCode,
			sun.tilt,
			sun.spin,
			sun.halo,
		);
		gl.uniform3fv(system.at.sunlight!, sunlight);
		// A far sight behind everything, if this system has one: its place and size, what it
		// is (1 a galaxy, 2 a bipolar nebula), how it leans, and its two colours.
		const { sight } = frame.system;
		gl.uniform4f(
			system.at.sight!,
			sight ? sight.x * aspect * scale : 0,
			sight ? sight.y * scale : 0,
			sight ? sight.size * Math.min(2, scale) : 0,
			sight ? (sight.kind === "galaxy" ? 1 : 2) : 0,
		);
		gl.uniform1f(system.at.sightTurn!, sight?.tilt ?? 0);
		gl.uniform3fv(system.at.sightNear!, sight?.near ?? dark);
		gl.uniform3fv(system.at.sightFar!, sight?.far ?? dark);
		for (const slot of slots) {
			const world = worlds[slot];
			const skin = skins.of(slot);
			bindPictures(gl, system.at, slot, skin, world, skins.blank);
			if (!world || !skin) {
				gl.uniform4f(system.at[`globe${slot}`]!, 0, 0, 0, 0);
				continue;
			}
			place(world, frame, aspect, placed);
			placed[3]! *= skins.fade;
			gl.uniform4fv(system.at[`globe${slot}`]!, placed);
			gl.uniform4f(
				system.at[`form${slot}`]!,
				(world.spin * frame.clock) % (Math.PI * 2),
				world.lean,
				world.relief,
				world.clouds,
			);
			const { ring } = world;
			gl.uniform4f(
				system.at[`ring${slot}`]!,
				ring?.inner ?? 0,
				ring?.outer ?? 0,
				ring?.open ?? 0,
				ring?.opacity ?? 0,
			);
			// The slope of the ground is read a step and a half away, across and up the picture.
			const { air } = world;
			gl.uniform4f(
				system.at[`look${slot}`]!,
				air?.depth ?? 0,
				world.seed,
				1.5 / skin.width,
				1.5 / skin.height,
			);
			const scatters = air?.colour ?? dark;
			gl.uniform4f(
				system.at[`air${slot}`]!,
				scatters[0]!,
				scatters[1]!,
				scatters[2]!,
				world.gloss,
			);
			gl.uniform2f(
				system.at[`shell${slot}`]!,
				air?.height ?? 0.01,
				air?.darkening ?? 1,
			);
			gl.uniform3fv(system.at[`ember${slot}`]!, world.ember ?? dark);
			gl.uniform3fv(system.at[`dust${slot}`]!, ring?.colour ?? dark);
		}
		cover();
	}

	/** The debris sweeping by, in front of the worlds: each piece a small picture of its own. */
	function drawDebris(frame: SpaceFrame, aspect: number, height: number) {
		// At speed the stars' streaks take over: the pieces are gone before the jump.
		const shows = 1 - frame.warp * 3;
		if (frame.pieces === 0 || shows <= 0) return;
		const { sun } = frame.system;
		const scale = passing(frame);
		gl.useProgram(rock.program);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.bindBuffer(gl.ARRAY_BUFFER, corners);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.uniform1f(rock.at.aspect!, aspect);
		const pieces = frame.debris;
		for (let piece = 0; piece < frame.pieces; piece++) {
			const o = piece * DEBRIS_STRIDE;
			const ahead = pieces[o + 2]!;
			// Across and up in half heights, as the worlds are placed.
			const reach = 1 / (ahead * halfView);
			const x = pieces[o]! * reach;
			const y = pieces[o + 1]! * reach;
			const radius = pieces[o + 3]! * reach;
			const away = Math.hypot(x, y) || 1;
			const alongX = x / away;
			const alongY = y / away;
			// The nearer it is, the faster it sweeps outwards and the longer it is drawn out.
			const smear = Math.min(
				longestSmear,
				(((away * pieces[o + 9]!) / ahead) * shutter) / radius,
			);
			const lightX = sun.x * aspect * scale - x;
			const lightY = sun.y * scale - y;
			const length = Math.hypot(lightX, lightY, sun.depth);
			gl.uniform4f(rock.at.spot!, x / aspect, y, radius, smear);
			gl.uniform2f(rock.at.along!, alongX, alongY);
			gl.uniform4f(
				rock.at.body!,
				smear,
				pieces[o + 4]!,
				pieces[o + 5]!,
				// It comes into sight out of the distance and does not start as a dot.
				shows * Math.min(1, (DEBRIS_FAR - ahead) / (DEBRIS_FAR * 0.4)),
			);
			// About a pixel and a half of soft edge, in the piece's own radius.
			gl.uniform1f(rock.at.soft!, Math.min(0.5, 3 / (radius * height)));
			gl.uniform3f(
				rock.at.tint!,
				pieces[o + 6]! * sunlight[0]!,
				pieces[o + 7]! * sunlight[1]!,
				pieces[o + 8]! * sunlight[2]!,
			);
			// The star's light, turned to the piece's own way.
			gl.uniform3f(
				rock.at.shine!,
				(lightX * alongX + lightY * alongY) / length,
				(lightY * alongX - lightX * alongY) / length,
				sun.depth / length,
			);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		}
	}

	return {
		resize(width: number, height: number, ratio: number) {
			pixels = ratio;
			gl.viewport(0, 0, width, height);
		},
		draw(frame: SpaceFrame, width: number, height: number) {
			const aspect = width / Math.max(1, height);
			skins.follow(frame.system, height, frame.arrival > 0, !frame.moving);
			gl.viewport(0, 0, width, height);
			gl.clear(gl.COLOR_BUFFER_BIT);
			drawStars(frame, aspect);
			// Until the next system begins to arrive nothing of it shows: the tunnel has the sky.
			const { colour } = frame.system.sun;
			const brightest = Math.max(...colour);
			for (let i = 0; i < 3; i++)
				sunlight[i] = 0.5 + (0.5 * colour[i]!) / brightest;
			if (frame.arrival > 0) drawSystem(frame, aspect, height);
			drawDebris(frame, aspect, height);
			if (frame.tunnel <= 0) return;
			gl.useProgram(tunnel.program);
			gl.uniform1f(tunnel.at.aspect!, aspect);
			// The stay in the system begins with the tunnel: a clock that never turns back inside it.
			gl.uniform1f(tunnel.at.clock!, frame.age);
			gl.uniform1f(tunnel.at.tunnel!, frame.tunnel);
			cover();
		},
	};
}

/** The canvas of the voyage through space, below the ribbons and the model; null without WebGL. */
export function createSpaceLayer(host: HTMLElement, onLost?: () => void) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-space";
	canvas.setAttribute("aria-hidden", "true");
	const gl = canvas.getContext("webgl", {
		alpha: false,
		antialias: false,
		depth: false,
		stencil: false,
	});
	if (!gl) return null;
	let lost = false;
	const whenLost = () => {
		lost = true;
		// A loop that is resting would never notice: tell the owner so it can make the layer again.
		onLost?.();
	};
	/** Giving the context back releases everything that was made in it. */
	function dispose() {
		canvas.removeEventListener("webglcontextlost", whenLost);
		canvas.remove();
		if (!lost) gl!.getExtension("WEBGL_lose_context")?.loseContext();
	}
	let scene: ReturnType<typeof createScene>;
	try {
		scene = createScene(gl);
	} catch (error) {
		dispose();
		throw error;
	}
	canvas.addEventListener("webglcontextlost", whenLost);
	// Before the ribbons' canvas and the model's, whichever was made first: later ones lie over it.
	host.insertBefore(canvas, host.querySelector("canvas"));
	return {
		canvas,
		/** Every pixel is worked out one by one: one and a half times the area's own size is enough. */
		resize() {
			const pixels = Math.min(devicePixelRatio, 1.5);
			canvas.width = Math.max(1, Math.round(host.clientWidth * pixels));
			canvas.height = Math.max(1, Math.round(host.clientHeight * pixels));
			if (!lost) scene.resize(canvas.width, canvas.height, pixels);
		},
		/** The browser took the context away: this layer draws nothing more and must be replaced. */
		get lost() {
			return lost;
		},
		draw(frame: SpaceFrame) {
			if (lost) return;
			scene.draw(frame, canvas.width, canvas.height);
		},
		dispose,
	};
}

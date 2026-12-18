import { build, createRandom } from "../backdrop-gl";
import {
	screenVertex,
	starFragment,
	starVertex,
	systemFragment,
	tunnelFragment,
} from "./shaders";
import { WORLD_COUNT, worldKinds } from "./systems";
import { STAR_DEPTH, passing, place, type SpaceFrame } from "./voyage";

const STARS = 4200;
const FLOAT = Float32Array.BYTES_PER_ELEMENT;
/** x, y, depth, brightness and whether this is the streak's tail. */
const STAR_STRIDE = 5;
/** Half the height the viewer sees at distance 1 (a 60 degree view). */
const halfView = Math.tan((60 * Math.PI) / 360);
/** Shorter streaks than this are not drawn: the points already show them. */
const shortestStreak = 0.5;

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
			"globe",
			"form",
			"ring",
			"paintA",
			"paintB",
			"paintC",
			"air",
		],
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
	const globe = new Float32Array(WORLD_COUNT * 4);
	const form = new Float32Array(WORLD_COUNT * 4);
	const ring = new Float32Array(WORLD_COUNT * 4);
	const paint = [0, 1, 2].map(() => new Float32Array(WORLD_COUNT * 3));
	const air = new Float32Array(WORLD_COUNT * 3);
	const placed = [0, 0, 0, 0];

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
		globe.fill(0);
		ring.fill(0);
		for (let i = 0; i < Math.min(worlds.length, WORLD_COUNT); i++) {
			const world = worlds[i]!;
			globe.set(place(world, frame, aspect, placed), i * 4);
			form[i * 4] = worldKinds.indexOf(world.kind);
			form[i * 4 + 1] = world.seed;
			form[i * 4 + 2] = (world.spin * frame.clock) % (Math.PI * 2);
			form[i * 4 + 3] = world.lean;
			if (world.ring) {
				ring[i * 4] = world.ring.inner;
				ring[i * 4 + 1] = world.ring.outer;
				ring[i * 4 + 2] = world.ring.open;
				ring[i * 4 + 3] = world.ring.opacity;
			}
			for (let part = 0; part < 3; part++)
				paint[part]!.set(world.paint[part]!, i * 3);
			air.set(world.air, i * 3);
		}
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
		gl.uniform4fv(system.at.globe!, globe);
		gl.uniform4fv(system.at.form!, form);
		gl.uniform4fv(system.at.ring!, ring);
		gl.uniform3fv(system.at.paintA!, paint[0]!);
		gl.uniform3fv(system.at.paintB!, paint[1]!);
		gl.uniform3fv(system.at.paintC!, paint[2]!);
		gl.uniform3fv(system.at.air!, air);
		cover();
	}

	return {
		resize(width: number, height: number, ratio: number) {
			pixels = ratio;
			gl.viewport(0, 0, width, height);
		},
		draw(frame: SpaceFrame, width: number, height: number) {
			const aspect = width / Math.max(1, height);
			gl.clear(gl.COLOR_BUFFER_BIT);
			drawStars(frame, aspect);
			// Until the next system begins to arrive nothing of it shows: the tunnel has the sky.
			if (frame.arrival > 0) drawSystem(frame, aspect, height);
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

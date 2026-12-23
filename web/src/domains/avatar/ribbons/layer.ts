import {
	build,
	createRandom,
	type Program,
} from "@eumenes/backdrops/parts/backdrop-gl";
import type { Vision } from "@eumenes/backdrops/parts/vision/kinds";
import { RIBBON_COUNT, RIBBON_LENGTH, SPINE_STRIDE } from "./flight";
import type { RibbonFrame } from "./motion";
import {
	EYE_DISTANCE,
	blurFragment,
	confettiFragment,
	confettiVertex,
	ribbonFragment,
	ribbonVertex,
	screenVertex,
	starFragment,
	starVertex,
} from "./shaders";
import { FAR, NEAR, halfView, shiftOf } from "./view";
import { createRibbonVision } from "./vision";

const CONFETTI = 90;
const STARS = 600;
const STRIP = RIBBON_LENGTH * 2;
const FLOAT = Float32Array.BYTES_PER_ELEMENT;
/** The light around the ribbons is drawn at a quarter of the size and spread from there. */
const haloShrink = 4;
const haloWideShrink = 8;
const haloTightGain = 0.65;
const haloWideGain = 0.55;
const carried = ["tilt", "pose", "shift", "lens"];

type Target = { framebuffer: WebGLFramebuffer; texture: WebGLTexture };

/** Squares scattered through the flight: where each is, how it is turned, and its corners. */
function confettiCorners() {
	const random = createRandom(11);
	const span = () => random() * 2000 - 1000;
	const values = new Float32Array(CONFETTI * 6 * 11);
	const square = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
	for (let i = 0; i < CONFETTI; i++) {
		const home = [span(), span(), span()];
		const spin = [random() * 6.28, random() * 6.28, random() * 6.28];
		// Most are small, a few large.
		const half = 30 * (0.1 + 1.4 * random() ** 3);
		for (let v = 0; v < 6; v++) {
			const lx = square[v * 2]!;
			const ly = square[v * 2 + 1]!;
			values.set(
				[...home, ...spin, lx * half, ly * half, i % RIBBON_COUNT, lx, ly],
				(i * 6 + v) * 11,
			);
		}
	}
	return values;
}

function starPoints() {
	const random = createRandom(5);
	const values = new Float32Array(STARS * 5);
	for (let i = 0; i < STARS; i++)
		values.set(
			[
				random() * 2000 - 1000,
				random() * 2000 - 1000,
				random() * 2000 - 1000,
				2 + 18 * random() ** 3,
				random() * 0.7,
			],
			i * 5,
		);
	return values;
}

/** Along the ribbon and which edge, for every corner of every strip. */
function stripPlaces() {
	const values = new Float32Array(RIBBON_COUNT * STRIP * 2);
	for (let i = 0; i < RIBBON_COUNT * RIBBON_LENGTH; i++) {
		const along = (i % RIBBON_LENGTH) / (RIBBON_LENGTH - 1);
		values.set([along, 1, along, -1], i * 4);
	}
	return values;
}

/** The two small pictures the halo is spread through, or null where the browser has none to give. */
function createTargets(
	gl: WebGL2RenderingContext,
	width: number,
	height: number,
) {
	const made: Target[] = [];
	let usable = true;
	const drop = () => {
		for (const target of made) {
			gl.deleteTexture(target.texture);
			gl.deleteFramebuffer(target.framebuffer);
		}
	};
	for (let i = 0; i < 2; i++) {
		const texture = gl.createTexture();
		const framebuffer = gl.createFramebuffer();
		if (!texture || !framebuffer) {
			gl.deleteTexture(texture);
			gl.deleteFramebuffer(framebuffer);
			break;
		}
		made.push({ texture, framebuffer });
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			width,
			height,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			texture,
			0,
		);
		const whole =
			gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		if (!whole) {
			usable = false;
			break;
		}
	}
	if (usable && made.length === 2)
		return { a: made[0]!, b: made[1]!, width, height, drop };
	drop();
	return null;
}

/** Everything the ribbons' picture is drawn with. Throws where the browser cannot provide it. */
function createScene(gl: WebGL2RenderingContext) {
	const lit = ["heart", "opacity"];
	const ribbon = build(
		gl,
		ribbonVertex,
		ribbonFragment,
		["centre", "side", "normal", "place"],
		[...carried, ...lit, "from", "to"],
	);
	const confetti = build(
		gl,
		confettiVertex,
		confettiFragment,
		["home", "spin", "corner", "local"],
		[...carried, ...lit, "clock", "bright", "palette"],
	);
	const stars = build(
		gl,
		starVertex,
		starFragment,
		["star", "glint"],
		[...carried, "pixels", "amount"],
	);
	const blur = build(
		gl,
		screenVertex,
		blurFragment,
		["corner"],
		["source", "stride", "amount"],
	);
	const fill = (values: Float32Array, usage: number) => {
		const buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, values, usage);
		return buffer;
	};
	// Every point of the spine is needed twice, once for each edge of the strip.
	const strips = new Float32Array(RIBBON_COUNT * STRIP * SPINE_STRIDE);
	const stripBuffer = fill(strips, gl.DYNAMIC_DRAW);
	const placeBuffer = fill(stripPlaces(), gl.STATIC_DRAW);
	const confettiBuffer = fill(confettiCorners(), gl.STATIC_DRAW);
	const starBuffer = fill(starPoints(), gl.STATIC_DRAW);
	const screenBuffer = fill(
		new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
		gl.STATIC_DRAW,
	);
	const lens = new Float32Array(16);
	let targets: ReturnType<typeof createTargets> = null;
	let wideTargets: ReturnType<typeof createTargets> = null;
	let uploaded = -1;
	let density = 1;

	/** Reads the next attributes from the bound buffer; slots past them are switched off. */
	function read(sizes: number[], first = 0) {
		const stride = sizes.reduce((sum, size) => sum + size, 0) * FLOAT;
		let offset = 0;
		sizes.forEach((size, i) => {
			gl.enableVertexAttribArray(first + i);
			gl.vertexAttribPointer(
				first + i,
				size,
				gl.FLOAT,
				false,
				stride,
				offset * FLOAT,
			);
			offset += size;
		});
		for (let slot = first + sizes.length; slot < 4; slot++)
			gl.disableVertexAttribArray(slot);
	}

	/** Without the small pictures the ribbons are drawn all the same, only without their halo. */
	function resize(width: number, height: number, pixels: number) {
		density = pixels;
		const small = {
			width: Math.max(1, Math.ceil(width / haloShrink)),
			height: Math.max(1, Math.ceil(height / haloShrink)),
		};
		const wide = {
			width: Math.max(1, Math.ceil(width / haloWideShrink)),
			height: Math.max(1, Math.ceil(height / haloWideShrink)),
		};
		if (targets?.width !== small.width || targets.height !== small.height) {
			targets?.drop();
			targets = createTargets(gl, small.width, small.height);
		}
		if (
			wideTargets?.width !== wide.width ||
			wideTargets.height !== wide.height
		) {
			wideTargets?.drop();
			wideTargets = createTargets(gl, wide.width, wide.height);
		}
	}

	function carry(program: Program, frame: RibbonFrame, shift: number) {
		gl.useProgram(program.program);
		gl.uniformMatrix3fv(program.at.tilt!, false, frame.tilt);
		gl.uniform3f(
			program.at.pose!,
			frame.pose.scale,
			frame.pose.lift,
			frame.pose.depth,
		);
		gl.uniform1f(program.at.shift!, shift);
		gl.uniformMatrix4fv(program.at.lens!, false, lens);
	}

	/** The ribbons and the confetti: everything that is lit. */
	function solids(frame: RibbonFrame, shift: number) {
		carry(ribbon, frame, shift);
		gl.uniform3f(ribbon.at.heart!, shift, frame.pose.lift, -frame.pose.depth);
		gl.uniform1f(ribbon.at.opacity!, frame.opacity);
		gl.bindBuffer(gl.ARRAY_BUFFER, stripBuffer);
		read([3, 3, 3]);
		gl.bindBuffer(gl.ARRAY_BUFFER, placeBuffer);
		read([2], 3);
		for (let i = 0; i < RIBBON_COUNT; i++) {
			const at = i * 4;
			if (frame.start[at + 3]! < 0.002) continue;
			gl.uniform4fv(ribbon.at.from!, frame.start.subarray(at, at + 4));
			gl.uniform4fv(ribbon.at.to!, frame.end.subarray(at, at + 4));
			gl.drawArrays(gl.TRIANGLE_STRIP, i * STRIP, STRIP);
		}
		if (frame.dust < 0.01) return;
		carry(confetti, frame, shift);
		gl.uniform3f(confetti.at.heart!, shift, frame.pose.lift, -frame.pose.depth);
		gl.uniform1f(confetti.at.opacity!, frame.opacity * Math.min(1, frame.dust));
		gl.uniform1f(confetti.at.clock!, frame.clock);
		gl.uniform1f(confetti.at.bright!, frame.end[3]!);
		gl.uniform4fv(confetti.at.palette!, frame.start);
		gl.bindBuffer(gl.ARRAY_BUFFER, confettiBuffer);
		read([3, 3, 3, 2]);
		gl.drawArrays(gl.TRIANGLES, 0, CONFETTI * 6);
	}

	function spread(
		source: WebGLTexture,
		across: number,
		down: number,
		amount: number,
	) {
		gl.useProgram(blur.program);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, source);
		gl.uniform1i(blur.at.source!, 0);
		gl.uniform2f(blur.at.stride!, across, down);
		gl.uniform1f(blur.at.amount!, amount);
		gl.bindBuffer(gl.ARRAY_BUFFER, screenBuffer);
		read([2]);
		gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
	}

	function upload(frame: RibbonFrame) {
		if (frame.revision === uploaded) return;
		uploaded = frame.revision;
		const spine = frame.spine;
		for (let from = 0, to = 0; from < spine.length; from += SPINE_STRIDE)
			for (let twice = 0; twice < 2; twice++)
				for (let n = 0; n < SPINE_STRIDE; n++) strips[to++] = spine[from + n]!;
		gl.bindBuffer(gl.ARRAY_BUFFER, stripBuffer);
		gl.bufferSubData(gl.ARRAY_BUFFER, 0, strips);
	}

	/** Makes the frame ready to draw; returns how far to the side its middle is. */
	function aim(frame: RibbonFrame, aspect: number) {
		upload(frame);
		lens.fill(0);
		lens[0] = 1 / (halfView * aspect);
		lens[5] = 1 / halfView;
		lens[10] = (FAR + NEAR) / (NEAR - FAR);
		lens[11] = -1;
		// The viewer stands back from the middle of the flight.
		lens[14] = (2 * FAR * NEAR) / (NEAR - FAR) - EYE_DISTANCE * lens[10];
		lens[15] = EYE_DISTANCE;
		return shiftOf(frame.pose, aspect);
	}

	/** Only what has depth, into whatever is bound and already cleared. */
	function drawSolids(frame: RibbonFrame, width: number, height: number) {
		const shift = aim(frame, width / height);
		gl.viewport(0, 0, width, height);
		gl.disable(gl.BLEND);
		gl.enable(gl.DEPTH_TEST);
		gl.depthMask(true);
		solids(frame, shift);
	}

	function draw(frame: RibbonFrame, width: number, height: number) {
		const shift = aim(frame, width / height);
		const halo = targets && frame.halo > 0.004 ? targets : null;
		const wideHalo = wideTargets && halo ? wideTargets : null;
		gl.clearColor(0, 0, 0, 0);
		gl.disable(gl.BLEND);
		if (halo) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, halo.a.framebuffer);
			gl.viewport(0, 0, halo.width, halo.height);
			gl.disable(gl.DEPTH_TEST);
			gl.clear(gl.COLOR_BUFFER_BIT);
			solids(frame, shift);
			gl.bindFramebuffer(gl.FRAMEBUFFER, halo.b.framebuffer);
			gl.clear(gl.COLOR_BUFFER_BIT);
			spread(halo.a.texture, 1 / halo.width, 0, 1);
			if (wideHalo) {
				gl.bindFramebuffer(gl.FRAMEBUFFER, wideHalo.a.framebuffer);
				gl.viewport(0, 0, wideHalo.width, wideHalo.height);
				gl.clear(gl.COLOR_BUFFER_BIT);
				spread(halo.b.texture, 0, 1 / halo.height, 1);
				gl.bindFramebuffer(gl.FRAMEBUFFER, wideHalo.b.framebuffer);
				gl.clear(gl.COLOR_BUFFER_BIT);
				spread(wideHalo.a.texture, 1.5 / wideHalo.width, 0, 1);
			}
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, width, height);
		gl.enable(gl.DEPTH_TEST);
		gl.depthMask(true);
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		solids(frame, shift);
		// Stars and the halo are light added on top; neither hides what is behind it.
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.depthMask(false);
		if (frame.dust >= 0.01) {
			carry(stars, frame, shift);
			gl.uniform1f(stars.at.pixels!, density);
			gl.uniform1f(stars.at.amount!, frame.opacity * Math.min(1, frame.dust));
			gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
			read([4, 1]);
			gl.drawArrays(gl.POINTS, 0, STARS);
		}
		gl.disable(gl.DEPTH_TEST);
		if (halo) {
			spread(
				halo.b.texture,
				0,
				1 / halo.height,
				frame.halo * (wideHalo ? haloTightGain : haloTightGain + haloWideGain),
			);
			if (wideHalo) {
				spread(
					wideHalo.b.texture,
					0,
					1.5 / wideHalo.height,
					frame.halo * haloWideGain,
				);
			}
		}
		gl.depthMask(true);
	}

	return { resize, draw, drawSolids };
}

/**
 * The ribbons' own canvas, laid behind the figure and above the area's colour and image. Returns
 * null where WebGL 2 is not available: the background then simply has no ribbons.
 */
export function createRibbonLayer(host: HTMLElement, onLost?: () => void) {
	const canvas = document.createElement("canvas");
	canvas.className = "avatar-ribbons";
	canvas.setAttribute("aria-hidden", "true");
	const gl = canvas.getContext("webgl2", {
		alpha: true,
		antialias: true,
		depth: true,
		stencil: false,
	});
	if (!gl) return null;
	let lost = false;
	let pixels = 1;
	/** Made once a vision is chosen. */
	let visions: ReturnType<typeof createRibbonVision> | undefined;
	const whenLost = () => {
		lost = true;
		// A loop that is resting would never notice: tell the owner so it can make the layer again.
		onLost?.();
	};
	/** Giving the context back releases everything that was made in it. */
	function dispose() {
		canvas.removeEventListener("webglcontextlost", whenLost);
		canvas.remove();
		visions?.dispose();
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
	host.append(canvas);
	return {
		canvas,
		/** Thin, sharp ribbons need every pixel, up to twice the area's own size. */
		resize() {
			pixels = Math.min(devicePixelRatio, 2);
			canvas.width = Math.max(1, Math.round(host.clientWidth * pixels));
			canvas.height = Math.max(1, Math.round(host.clientHeight * pixels));
			if (lost) return;
			scene.resize(canvas.width, canvas.height, pixels);
			visions?.resize(pixels);
		},
		/** The browser took the context away: this layer draws nothing more and must be replaced. */
		get lost() {
			return lost;
		},
		draw(frame: RibbonFrame, vision: Vision, still: boolean) {
			if (lost) return;
			if (vision !== "none" && !visions) {
				visions = createRibbonVision(canvas, gl, scene);
				visions.resize(pixels);
			}
			if (visions) visions.draw(frame, vision, still);
			else scene.draw(frame, canvas.width, canvas.height);
		},
		dispose,
	};
}

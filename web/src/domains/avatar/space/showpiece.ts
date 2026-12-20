import { build, type Program } from "../backdrop-gl";
import {
	blackHoleFragment,
	galaxyFragment,
	galaxyStarFragment,
	galaxyStarVertex,
	layFragment,
	layVertex,
	nebulaFragment,
	pictureVertex,
} from "./showpiece-shaders";
import type { ShowpieceKind, StarSystem } from "./systems";
import { passing, type SpaceFrame } from "./voyage";

const sceneUniforms = [
	"resolution",
	"time",
	"inclination",
	"azimuth",
	"magnification",
	"roll",
	"sky",
];

/**
 * How each showpiece is seen inside its square, as VOID shows it: how much it is enlarged (so
 * that the whole of it fits with room for its glow) and how the view is turned about its line
 * of sight.
 */
const views: Record<ShowpieceKind, { magnification: number; roll: number }> = {
	"black-hole": { magnification: 1.5, roll: 0.23 },
	galaxy: { magnification: 1.35, roll: 0.45 },
	nebula: { magnification: 1.85, roll: 0 },
};
/** The square is worked out at no more pixels than this a side. */
const largestPicture = 1024;
const FLOAT = Float32Array.BYTES_PER_ELEMENT;
const GALAXY_STARS = 100000;
/** x, y, z, r, g, b and size. */
const GALAXY_STRIDE = 7;

/** VOID's numbers: the same for every galaxy. */
function lcg(seed: number) {
	let state = seed;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 4294967296;
	};
}

/** The galaxy's stars: a bulge, a bar and two arms with a scatter between them (VOID's). */
function galaxyStars() {
	const random = lcg(1986);
	const gaussian = () =>
		Math.sqrt(-2 * Math.log(Math.max(1e-6, random()))) *
		Math.cos(random() * Math.PI * 2);
	const data = new Float32Array(GALAXY_STARS * GALAXY_STRIDE);
	for (let i = 0; i < GALAXY_STARS; i++) {
		let x: number;
		let y: number;
		let z: number;
		let r: number;
		if (i < 17000) {
			x = gaussian();
			z = gaussian();
			y = gaussian() * 0.48;
			r = Math.hypot(x, z);
		} else if (i < 29000) {
			x = gaussian() * 2.1;
			z = gaussian() * 0.5;
			y = gaussian() * 0.2;
			r = Math.hypot(x, z);
		} else {
			r = 2.4 + random() ** 0.65 * 9.5;
			const arm =
				random() < 0.78
					? Math.floor(random() * 2) * Math.PI
					: Math.PI * 0.5 + Math.floor(random() * 2) * Math.PI;
			const angle =
				arm +
				4.3 * Math.log(r / 1.6) +
				gaussian() * (0.085 + 0.025 * r) +
				0.06 * Math.sin(r * 1.7 + arm) +
				0.04 * Math.sin(r * 3.3);
			x = Math.cos(angle) * r;
			z = Math.sin(angle) * r;
			y = gaussian() * (0.055 + 0.007 * r);
			if (random() < 0.17) {
				const around = random() * Math.PI * 2;
				x = Math.cos(around) * r;
				z = Math.sin(around) * r;
			}
		}
		const tint = random();
		const colour =
			r < 3.4
				? [0.95, 0.82 + tint * 0.1, 0.64 + tint * 0.2]
				: tint < 0.45
					? [0.68, 0.77, 0.93]
					: tint < 0.87
						? [0.9, 0.89, 0.84]
						: [0.92, 0.76, 0.59];
		const brightness = 0.18 + random() ** 3 * 0.75;
		const size = random() > 0.996 ? 3.7 : 1.0 + random() * 1.1;
		data.set(
			[x, y, z, ...colour.map((v) => v * brightness), size],
			i * GALAXY_STRIDE,
		);
	}
	return data;
}

/** The starfield the black hole bends, all round it (VOID's). */
function bentSky() {
	const sky = document.createElement("canvas");
	sky.width = 2048;
	sky.height = 1024;
	const c = sky.getContext("2d");
	if (!c) return sky;
	c.fillStyle = "#04060a";
	c.fillRect(0, 0, 2048, 1024);
	const random = lcg(512);
	// A faint band of light, so that the bending shows even between the stars.
	for (let i = 0; i < 600; i++) {
		const x = random() * 2048;
		const y =
			512 + Math.sin((x / 2048) * Math.PI * 4) * 95 + (random() - 0.5) * 135;
		const r = 12 + random() * 68;
		const g = c.createRadialGradient(x, y, 0, x, y, r);
		g.addColorStop(0, "rgba(65,76,100,.014)");
		g.addColorStop(1, "rgba(35,43,63,0)");
		c.fillStyle = g;
		c.fillRect(x - r, y - r, r * 2, r * 2);
	}
	for (let i = 0; i < 7800; i++) {
		const x = random() * 2048;
		const y = random() * 1024;
		const bright = random();
		const r = 0.22 + random() * 0.65;
		c.fillStyle = `rgba(${170 + random() * 80},${185 + random() * 70},245,${0.16 + bright * 0.64})`;
		c.beginPath();
		c.arc(x, y, r, 0, Math.PI * 2);
		c.fill();
		if (bright > 0.992) {
			const g = c.createRadialGradient(x, y, 0, x, y, 4);
			g.addColorStop(0, "#e7f3ffc0");
			g.addColorStop(0.2, "#cfe5ff85");
			g.addColorStop(1, "#cfe5ff00");
			c.fillStyle = g;
			c.fillRect(x - 4, y - 4, 8, 8);
		}
	}
	return sky;
}

function texture(gl: WebGLRenderingContext, wrap: number) {
	const made = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, made);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	return made;
}

/**
 * Where a showpiece shows in this frame, in half heights from the middle of the area: its
 * centre, half the side of its square, and how much of it shows. It grows out of the point
 * ahead on arriving and slides slowly while the viewer coasts, as a world does; in a narrow
 * area it is smaller and kept mostly inside.
 */
export function placeShowpiece(
	showpiece: NonNullable<StarSystem["showpiece"]>,
	frame: SpaceFrame,
	aspect: number,
) {
	const half = showpiece.size * Math.min(1, Math.max(0.6, aspect));
	const slide = frame.age * (0.3 + Math.min(1, showpiece.size));
	const inside = Math.max(0, aspect - half * 0.7);
	const x =
		Math.sign(showpiece.x) * Math.min(Math.abs(showpiece.x) * aspect, inside) +
		frame.system.drift[0] * slide;
	const y = showpiece.y + frame.system.drift[1] * slide;
	const scale = passing(frame);
	return {
		x: x * scale,
		y: y * scale,
		half: half * Math.min(2, scale),
		present: Math.min(1, frame.arrival * 1.5) * (1 - frame.leaving),
	};
}

/**
 * Draws the showpiece of a showpiece system into a square picture of its own, then lays it on
 * the sky. Its programs, its galaxy stars and the bent starfield are made the first time they
 * are needed. Works in the sky layer's own WebGL context; `corners` is its full-area square.
 */
export function createShowpiece(
	gl: WebGLRenderingContext,
	corners: WebGLBuffer | null,
) {
	const programs: Partial<Record<ShowpieceKind, Program>> = {};
	/** A kind this device cannot draw (its program did not build): its systems show only stars. */
	const failed = new Set<ShowpieceKind>();
	let lay: Program | undefined;
	let stars: Program | undefined;
	let starBuffer: WebGLBuffer | null = null;
	let sky: WebGLTexture | null = null;
	let picture: WebGLTexture | null = null;
	let target: WebGLFramebuffer | null = null;
	let side = 0;

	function program(kind: ShowpieceKind) {
		const made = programs[kind];
		if (made) return made;
		const fragment =
			kind === "black-hole"
				? blackHoleFragment
				: kind === "galaxy"
					? galaxyFragment
					: nebulaFragment;
		return (programs[kind] = build(
			gl,
			pictureVertex,
			fragment,
			["corner"],
			sceneUniforms,
		));
	}

	/** A square picture of about this many pixels a side; kept while the size hardly changes. */
	function prepare(wanted: number) {
		const pixels = Math.max(
			64,
			Math.min(largestPicture, Math.round(wanted / 32) * 32),
		);
		if (target && Math.abs(pixels - side) < side * 0.2) return;
		side = pixels;
		if (!picture) picture = texture(gl, gl.CLAMP_TO_EDGE);
		gl.bindTexture(gl.TEXTURE_2D, picture);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			side,
			side,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		if (!target) target = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, target);
		gl.framebufferTexture2D(
			gl.FRAMEBUFFER,
			gl.COLOR_ATTACHMENT0,
			gl.TEXTURE_2D,
			picture,
			0,
		);
	}

	/** Only the black hole reads the bent starfield; the others get nothing on its unit. */
	function bindSky(at: Program["at"], kind: ShowpieceKind) {
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, kind === "black-hole" ? sky : null);
		gl.uniform1i(at.sky!, 0);
	}

	function setView(
		at: Program["at"],
		showpiece: NonNullable<StarSystem["showpiece"]>,
		clock: number,
	) {
		const view = views[showpiece.kind];
		gl.uniform2f(at.resolution!, side, side);
		gl.uniform1f(at.time!, clock);
		gl.uniform1f(at.inclination!, showpiece.incline);
		gl.uniform1f(at.azimuth!, showpiece.turn);
		gl.uniform1f(at.magnification!, view.magnification);
		gl.uniform1f(at.roll!, view.roll);
	}

	function makeStars() {
		if (stars) return stars;
		const made = build(
			gl,
			galaxyStarVertex,
			galaxyStarFragment,
			["stellarPosition", "stellarColor", "stellarSize"],
			sceneUniforms.filter((name) => name !== "sky"),
		);
		starBuffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, galaxyStars(), gl.STATIC_DRAW);
		return (stars = made);
	}

	function makeSky() {
		if (sky) return;
		sky = texture(gl, gl.REPEAT);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			bentSky(),
		);
	}

	/**
	 * Builds what this kind needs, once. A device that cannot build it (no high precision in
	 * fragment shaders, say) loses only this kind, not the whole sky. Returns whether it can draw.
	 */
	function ready(kind: ShowpieceKind) {
		if (failed.has(kind)) return false;
		try {
			program(kind);
			if (kind === "black-hole") makeSky();
			if (kind === "galaxy") makeStars();
			if (!lay)
				lay = build(
					gl,
					layVertex,
					layFragment,
					["corner"],
					["spot", "source", "resolution", "present"],
				);
			return true;
		} catch (error) {
			failed.add(kind);
			console.warn("Space showpiece unavailable:", kind, error);
			return false;
		}
	}

	function drawGalaxyStars(
		showpiece: NonNullable<StarSystem["showpiece"]>,
		clock: number,
	) {
		const stars = makeStars();
		gl.useProgram(stars.program);
		setView(stars.at, showpiece, clock);
		gl.bindBuffer(gl.ARRAY_BUFFER, starBuffer);
		const stride = GALAXY_STRIDE * FLOAT;
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * FLOAT);
		gl.enableVertexAttribArray(2);
		gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 6 * FLOAT);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE);
		gl.drawArrays(gl.POINTS, 0, GALAXY_STARS);
		gl.disableVertexAttribArray(1);
		gl.disableVertexAttribArray(2);
	}

	return {
		/**
		 * Gets the next system's showpiece ready while the tunnel hides the sky, so that its
		 * programs, stars and starfield are not made in the frame where it comes into sight.
		 */
		prepare(system: StarSystem) {
			if (system.showpiece) ready(system.showpiece.kind);
		},
		/**
		 * Draws the system's showpiece, if it has one, over what the sky layer has drawn so far.
		 * `width` and `height` are the layer's own pixels.
		 */
		draw(frame: SpaceFrame, width: number, height: number) {
			const { showpiece } = frame.system;
			if (!showpiece) return;
			const aspect = width / Math.max(1, height);
			const spot = placeShowpiece(showpiece, frame, aspect);
			if (spot.present <= 0 || spot.half <= 0) return;
			// The picture is as sharp as the square is at its own size, not while it swells.
			const showpieceSide =
				showpiece.size * Math.min(1, Math.max(0.6, aspect)) * height;
			if (!ready(showpiece.kind)) return;
			prepare(showpieceSide);
			const scene = program(showpiece.kind);
			gl.bindFramebuffer(gl.FRAMEBUFFER, target);
			gl.viewport(0, 0, side, side);
			gl.disable(gl.BLEND);
			gl.useProgram(scene.program);
			setView(scene.at, showpiece, frame.clock);
			bindSky(scene.at, showpiece.kind);
			gl.bindBuffer(gl.ARRAY_BUFFER, corners);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			if (showpiece.kind === "galaxy") drawGalaxyStars(showpiece, frame.clock);
			gl.bindFramebuffer(gl.FRAMEBUFFER, null);
			gl.viewport(0, 0, width, height);
			gl.useProgram(lay!.program);
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, picture);
			gl.uniform1i(lay!.at.source!, 0);
			gl.uniform2f(lay!.at.resolution!, side, side);
			gl.uniform1f(lay!.at.present!, spot.present);
			gl.uniform4f(lay!.at.spot!, spot.x, spot.y, spot.half, aspect);
			gl.bindBuffer(gl.ARRAY_BUFFER, corners);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
		},
	};
}

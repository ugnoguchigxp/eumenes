import {
	AddEquation,
	BufferAttribute,
	BufferGeometry,
	CanvasTexture,
	ClampToEdgeWrapping,
	CustomBlending,
	HalfFloatType,
	LinearFilter,
	Mesh,
	NoBlending,
	OneFactor,
	Points,
	RawShaderMaterial,
	RepeatWrapping,
	Scene,
	Vector2,
	Vector4,
	WebGLRenderTarget,
	type Camera,
	type WebGLRenderer,
} from "three";
import {
	minus,
	project,
	shownRadius,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import type { Layout } from "./layout";
import { createPlane } from "./passes";
import {
	blackHoleFragment,
	galaxyFragment,
	galaxyStarFragment,
	galaxyStarVertex,
	layFragment,
	nebulaFragment,
	pictureVertex,
} from "./showpiece-shaders";
import type { ShowpieceKind, StarSystem } from "./systems";

/**
 * How each showpiece is seen inside its square: how much it is enlarged (so that the whole of it
 * fits with room for its glow) and how the view is turned about its line of sight.
 */
const views: Record<ShowpieceKind, { magnification: number; roll: number }> = {
	"black-hole": { magnification: 1.5, roll: 0.23 },
	galaxy: { magnification: 1.35, roll: 0.45 },
	nebula: { magnification: 1.72, roll: 0 },
};
const fragments: Record<ShowpieceKind, string> = {
	"black-hole": blackHoleFragment,
	galaxy: galaxyFragment,
	nebula: nebulaFragment,
};
/** The square is worked out at no more pixels than this a side. */
const largestPicture = 1024;
const GALAXY_STARS = 100000;
/** A picture that hardly changes is worked out in so many parts, one a frame. */
const bands = 8;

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
	const places = new Float32Array(GALAXY_STARS * 3);
	const colours = new Float32Array(GALAXY_STARS * 3);
	const sizes = new Float32Array(GALAXY_STARS);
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
		places.set([x, y, z], i * 3);
		colours.set(
			colour.map((v) => v * brightness),
			i * 3,
		);
		sizes[i] = size;
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("stellarPosition", new BufferAttribute(places, 3));
	geometry.setAttribute("stellarColor", new BufferAttribute(colours, 3));
	geometry.setAttribute("stellarSize", new BufferAttribute(sizes, 1));
	geometry.setDrawRange(0, GALAXY_STARS);
	return geometry;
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

/**
 * Draws the showpiece of a showpiece system into a square picture of its own, and lays that on
 * the sky. Its galaxy stars and the bent starfield are made the first time they are needed.
 */
export function createShowpiece(
	renderer: WebGLRenderer,
	geometry: BufferGeometry,
	camera: Camera,
) {
	const view = {
		resolution: { value: new Vector2() },
		time: { value: 0 },
		inclination: { value: 0 },
		azimuth: { value: 0 },
		magnification: { value: 1 },
		roll: { value: 0 },
	};
	const sky = { value: null as CanvasTexture | null };
	const easel = new Scene();
	const materials = Object.fromEntries(
		Object.entries(fragments).map(([kind, fragmentShader]) => [
			kind,
			new RawShaderMaterial({
				vertexShader: pictureVertex,
				fragmentShader,
				uniforms: { ...view, sky },
				depthTest: false,
				depthWrite: false,
				blending: NoBlending,
			}),
		]),
	) as Record<ShowpieceKind, RawShaderMaterial>;
	const board = new Mesh(geometry, materials.galaxy);
	const starMaterial = new RawShaderMaterial({
		vertexShader: galaxyStarVertex,
		fragmentShader: galaxyStarFragment,
		uniforms: view,
		depthTest: false,
		depthWrite: false,
		blending: CustomBlending,
		blendEquation: AddEquation,
		blendSrc: OneFactor,
		blendDst: OneFactor,
	});
	let stars: Points<BufferGeometry, RawShaderMaterial> | undefined;
	board.frustumCulled = false;
	easel.add(board);
	const night = new Scene();
	const plane = createPlane(geometry, 3, layFragment, {
		source: { value: null },
		points: { value: null },
		pointed: { value: 0 },
		spot: { value: new Vector4() },
	});

	const picture = () =>
		new WebGLRenderTarget(64, 64, {
			type: HalfFloatType,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			wrapS: ClampToEdgeWrapping,
			wrapT: ClampToEdgeWrapping,
			generateMipmaps: false,
			depthBuffer: false,
		});
	/** What is shown, what is being worked out behind it, and the galaxy's stars of this moment. */
	let showing = picture();
	let next = picture();
	const points = picture();
	/** The system the pictures are of, and how much of the next one is worked out, 0 to 1. */
	let of = "";
	let done = 0;
	let begun = 0;

	/** Gives every picture about this many pixels a side; kept while the size hardly changes. */
	function stretch(wanted: number) {
		const pixels = Math.max(
			64,
			Math.min(largestPicture, Math.round(wanted / 32) * 32),
		);
		if (Math.abs(pixels - showing.width) < showing.width * 0.2) return false;
		for (const target of [showing, next, points])
			target.setSize(pixels, pixels);
		return true;
	}

	/**
	 * Works out the next `share` of the picture, from below upwards. A galaxy and a nebula turn so
	 * slowly that a picture lasts for several frames; the black hole's whirls and is made anew
	 * in each.
	 */
	function work(share: number, clock: number) {
		if (done === 0) begun = clock;
		view.time.value = begun;
		const { width, height } = next;
		const from = Math.round(done * height);
		done = Math.min(1, done + share);
		next.scissorTest = true;
		next.scissor.set(0, from, width, Math.round(done * height) - from);
		renderer.setRenderTarget(next);
		renderer.render(easel, camera);
		renderer.setRenderTarget(null);
		if (done < 1) return;
		[showing, next] = [next, showing];
		done = 0;
	}

	/** Makes what this kind needs beside its program, once. */
	function prepare({ showpiece }: StarSystem) {
		if (showpiece?.kind === "black-hole" && !sky.value) {
			sky.value = new CanvasTexture(bentSky());
			sky.value.wrapS = RepeatWrapping;
			sky.value.generateMipmaps = false;
			sky.value.minFilter = LinearFilter;
		}
		if (showpiece?.kind === "galaxy" && !stars) {
			stars = new Points(galaxyStars(), starMaterial);
			stars.frustumCulled = false;
			stars.renderOrder = 1;
			night.add(stars);
		}
	}

	return {
		mesh: plane.mesh,
		materials: [...Object.values(materials), starMaterial],
		/** Gets the next system's showpiece ready while the tunnel hides the sky. */
		prepare,
		/** Works out the picture of this moment and puts it in its place; before the sky is drawn. */
		draw(
			system: StarSystem,
			layout: Layout,
			lens: SpaceCamera,
			from: Vec3,
			clock: number,
			present: number,
			height: number,
		) {
			plane.mesh.visible = false;
			const { showpiece } = system;
			const place = layout.showpiece;
			if (!showpiece || !place || present <= 0) return;
			const way = minus(place.at, from);
			const spot = project(lens, way);
			if (!spot) return;
			const half = shownRadius(lens.focal, place.radius, Math.hypot(...way));
			plane.put(spot.x, spot.y, half, half, lens.aspect);
			if (!plane.mesh.visible) return;
			prepare(system);
			// As sharp as the square is at its own size, not while it swells.
			const { kind } = showpiece;
			const name = `${system.index} ${kind} ${showpiece.turn}`;
			const fresh = stretch(place.half * height) || name !== of;
			if (fresh) {
				of = name;
				done = 0;
			}
			view.resolution.value.set(showing.width, showing.height);
			view.inclination.value = showpiece.incline;
			view.azimuth.value = showpiece.turn;
			view.magnification.value = views[kind].magnification;
			view.roll.value = views[kind].roll;
			board.material = materials[kind];
			work(fresh || kind === "black-hole" ? 1 : 1 / bands, clock);
			const pointed = kind === "galaxy" && !!stars;
			if (pointed) {
				view.time.value = clock;
				renderer.setRenderTarget(points);
				renderer.setClearColor(0, 0);
				renderer.clear();
				renderer.render(night, camera);
				renderer.setRenderTarget(null);
			}
			plane.uniforms.source!.value = showing.texture;
			plane.uniforms.points!.value = points.texture;
			plane.uniforms.pointed!.value = pointed ? 1 : 0;
			plane.uniforms.spot!.value.set(spot.x, spot.y, half, present);
		},
		dispose() {
			for (const target of [showing, next, points]) target.dispose();
			sky.value?.dispose();
			stars?.geometry.dispose();
			starMaterial.dispose();
			for (const material of Object.values(materials)) material.dispose();
			plane.dispose();
		},
	};
}

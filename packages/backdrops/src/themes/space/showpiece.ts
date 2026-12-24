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
	Vector3,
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
	globularFragment,
	globularVertex,
	layFragment,
	nebulaFragment,
	pictureVertex,
	remnantFragment,
	ringNebulaFragment,
} from "./showpiece-shaders";
import type { ShowpieceKind, StarSystem } from "./systems";
import type { Rgb } from "../../parts/colour";

/**
 * How each showpiece is seen inside its square: how much it is enlarged (so that the whole of it
 * fits with room for its glow) and how the view is turned about its line of sight.
 */
const views: Record<ShowpieceKind, { magnification: number; roll: number }> = {
	// For a disc that reaches as far as VOID's: a larger one is enlarged less.
	"black-hole": { magnification: 1.5, roll: 0.23 },
	galaxy: { magnification: 1.35, roll: 0.45 },
	nebula: { magnification: 1.72, roll: 0 },
	"ring-nebula": { magnification: 2, roll: 0.6 },
	remnant: { magnification: 2, roll: 0 },
	globular: { magnification: 1, roll: 0.5 },
};
const usualDisc = 9.6;
/** What is worked out pixel by pixel; a globular cluster is nothing but points. */
const fragments: Record<Exclude<ShowpieceKind, "globular">, string> = {
	"black-hole": blackHoleFragment,
	galaxy: galaxyFragment,
	nebula: nebulaFragment,
	"ring-nebula": ringNebulaFragment,
	remnant: remnantFragment,
};
/** These do not change while they are looked at: one picture is enough. */
const still = new Set<ShowpieceKind>(["ring-nebula", "remnant", "globular"]);
/** A calm colour as one of light: its strongest channel 1, and as deep again as before it was calmed. */
function lightOf(colour: Rgb, deep: number) {
	const most = Math.max(...colour);
	return new Vector3(...colour.map((channel) => (channel / most) ** deep));
}
const deepness: Record<ShowpieceKind, number> = {
	"black-hole": 2.2,
	galaxy: 1,
	nebula: 1.8,
	"ring-nebula": 1.4,
	remnant: 1.3,
	globular: 1.5,
};
/** The square is worked out at no more pixels than this a side. */
const largestPicture = 1024;
const GALAXY_STARS = 100000;
const CLUSTER_STARS = 24000;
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

/**
 * The galaxy's stars: a bulge, a bar and arms with a scatter between them (VOID's). How many arms
 * there are and how they wind is worked out as they are drawn (`galaxyStarVertex`).
 */
function galaxyStars() {
	const random = lcg(1986);
	const gaussian = () =>
		Math.sqrt(-2 * Math.log(Math.max(1e-6, random()))) *
		Math.cos(random() * Math.PI * 2);
	const places = new Float32Array(GALAXY_STARS * 3);
	const colours = new Float32Array(GALAXY_STARS * 3);
	const sizes = new Float32Array(GALAXY_STARS);
	const arms = new Float32Array(GALAXY_STARS);
	for (let i = 0; i < GALAXY_STARS; i++) {
		let x: number;
		let y: number;
		let z: number;
		let r: number;
		let arm = -1;
		if (i < 17000) {
			arm = -2;
			x = gaussian();
			z = gaussian();
			y = gaussian() * 0.48;
			r = Math.hypot(x, z);
		} else if (i < 29000) {
			arm = -3;
			x = gaussian() * 2.1;
			z = gaussian() * 0.5;
			y = gaussian() * 0.2;
			r = Math.hypot(x, z);
		} else {
			r = 2.4 + random() ** 0.65 * 9.5;
			arm = (random() < 0.78 ? 0 : 1) + random() * 0.999;
			x = r;
			y = gaussian() * (0.055 + 0.007 * r);
			z =
				gaussian() * (0.085 + 0.025 * r) +
				0.06 * Math.sin(r * 1.7) +
				0.04 * Math.sin(r * 3.3);
			if (random() < 0.17) {
				arm = -1;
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
		arms[i] = arm;
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("stellarPosition", new BufferAttribute(places, 3));
	geometry.setAttribute("stellarColor", new BufferAttribute(colours, 3));
	geometry.setAttribute("stellarSize", new BufferAttribute(sizes, 1));
	geometry.setAttribute("stellarArm", new BufferAttribute(arms, 1));
	geometry.setDrawRange(0, GALAXY_STARS);
	return geometry;
}

/** The members of a globular cluster: few are bright. */
function clusterStars() {
	const random = lcg(77);
	const members = new Float32Array(CLUSTER_STARS * 4);
	const lights = new Float32Array(CLUSTER_STARS * 2);
	for (let i = 0; i < CLUSTER_STARS; i++) {
		const z = random() * 2 - 1;
		const turn = random() * Math.PI * 2;
		const flat = Math.sqrt(1 - z * z);
		members.set(
			[
				Math.cos(turn) * flat,
				Math.sin(turn) * flat,
				z,
				0.002 + random() * 0.99,
			],
			i * 4,
		);
		lights.set([random() ** 5, random()], i * 2);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("member", new BufferAttribute(members, 4));
	geometry.setAttribute("light", new BufferAttribute(lights, 2));
	geometry.setDrawRange(0, CLUSTER_STARS);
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
 * the sky. The stars of a galaxy and of a cluster and the bent starfield are made the first time
 * they are needed.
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
		shape: { value: new Vector4() },
		tintA: { value: new Vector3() },
		tintB: { value: new Vector3() },
		own: { value: 0 },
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
	) as Record<keyof typeof fragments, RawShaderMaterial>;
	const board = new Mesh(geometry, materials.galaxy);
	const pointed = (vertexShader: string, fragmentShader: string) =>
		new RawShaderMaterial({
			vertexShader,
			fragmentShader,
			uniforms: view,
			depthTest: false,
			depthWrite: false,
			blending: CustomBlending,
			blendEquation: AddEquation,
			blendSrc: OneFactor,
			blendDst: OneFactor,
		});
	const starMaterials = {
		galaxy: pointed(galaxyStarVertex, galaxyStarFragment),
		globular: pointed(globularVertex, globularFragment),
	};
	const stars: Partial<
		Record<
			keyof typeof starMaterials,
			Points<BufferGeometry, RawShaderMaterial>
		>
	> = {};
	board.frustumCulled = false;
	easel.add(board);
	const night = new Scene();
	const plane = createPlane(geometry, 3, layFragment, {
		source: { value: null },
		points: { value: null },
		pointed: { value: 0 },
		spot: { value: new Vector4() },
		haze: { value: new Vector4() },
		flat_: { value: new Vector2(1, 0) },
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
	/** What is shown, what is being worked out behind it, and the stars of a galaxy (of this moment) or cluster. */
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
		const kind = showpiece?.kind;
		if ((kind === "galaxy" || kind === "globular") && !stars[kind]) {
			const made = new Points(
				kind === "galaxy" ? galaxyStars() : clusterStars(),
				starMaterials[kind],
			);
			made.frustumCulled = false;
			made.visible = false;
			stars[kind] = made;
			night.add(made);
		}
	}
	/** Draws the stars of a galaxy or a cluster into their picture. */
	function point(kind: keyof typeof stars) {
		for (const [name, cloud] of Object.entries(stars))
			cloud.visible = name === kind;
		renderer.setRenderTarget(points);
		renderer.setClearColor(0, 0);
		renderer.clear();
		renderer.render(night, camera);
		renderer.setRenderTarget(null);
	}

	return {
		mesh: plane.mesh,
		materials: [...Object.values(materials), ...Object.values(starMaterials)],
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
			const { kind, form } = showpiece;
			const name = `${system.index} ${kind} ${showpiece.turn}`;
			const fresh = stretch(place.half * height) || name !== of;
			if (fresh) {
				of = name;
				done = 0;
			}
			view.resolution.value.set(showing.width, showing.height);
			view.inclination.value = showpiece.incline;
			view.azimuth.value = showpiece.turn;
			view.magnification.value =
				views[kind].magnification *
				(kind === "black-hole" ? usualDisc / form.shape[0] : 1);
			view.roll.value = views[kind].roll;
			view.shape.value.set(...form.shape);
			view.tintA.value.copy(lightOf(form.tints[0], deepness[kind]));
			view.tintB.value.copy(lightOf(form.tints[1], deepness[kind]));
			view.own.value = form.seed;
			if (kind !== "globular") {
				board.material = materials[kind];
				if (fresh || !still.has(kind))
					work(fresh || kind === "black-hole" ? 1 : 1 / bands, clock);
			}
			if (kind === "galaxy") {
				view.time.value = clock;
				point(kind);
			} else if (kind === "globular" && fresh) point(kind);
			const { uniforms } = plane;
			uniforms.source!.value = showing.texture;
			uniforms.points!.value = points.texture;
			uniforms.pointed!.value =
				kind === "galaxy" ? 1 : kind === "globular" ? 2 : 0;
			uniforms.haze!.value.set(
				...form.tints[1].map((red, i) => 0.6 * red + 0.4 * form.tints[0][i]!),
				form.shape[0] * 1.1,
			);
			uniforms.flat_!.value.set(form.shape[1], view.roll.value);
			plane.uniforms.spot!.value.set(spot.x, spot.y, half, present);
		},
		dispose() {
			for (const target of [showing, next, points]) target.dispose();
			sky.value?.dispose();
			for (const cloud of Object.values(stars)) cloud.geometry.dispose();
			for (const material of Object.values(starMaterials)) material.dispose();
			for (const material of Object.values(materials)) material.dispose();
			plane.dispose();
		},
	};
}

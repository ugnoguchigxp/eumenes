import {
	Matrix3,
	Vector2,
	Vector3,
	Vector4,
	type BufferGeometry,
	type Camera,
	type Data3DTexture,
	type WebGLRenderer,
} from "three";
import {
	along,
	axisOf,
	ballAxes,
	cross,
	minus,
	outOf,
	times,
	unit,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import { shown, type Layout } from "./layout";
import { createPlane, type Plane } from "./passes";
import { createSkins } from "./skins";
import { WORLD_COUNT, type StarSystem, type World } from "./systems";
import type { SpaceFrame } from "./voyage";
import { stormAt } from "./weather";
import { CASTERS, worldFragment } from "./world-shader";

const dark = [0, 0, 0] as const;
/** An aurora never adds more than so much of its own colour: 90 of 255 in its strongest channel. */
const brightestAurora = 0.54;
/** The worlds are drawn from this place in the order on, the farthest first. */
const order = 4;

/** Which of the shader's branches a world needs. */
function variantOf(world: World) {
	const kind =
		world.kind === "gas" ? "GAS" : world.kind === "haze" ? "HAZE" : "GROUND";
	return world.ring ? `${kind} RINGED` : kind;
}
const cloudy = new Set<World["kind"]>(["gas", "haze"]);
const variants = ["GROUND", "GAS", "HAZE", "GAS RINGED", "HAZE RINGED"];

/** The kinds whose ground craters have struck. */
const pitted = new Set<World["kind"]>(["barren", "desert", "ice"]);

/** How far a world opens its pole towards the viewer: as its ring does, or a little either way. */
const openOf = ({ ring, seed }: World) =>
	ring?.open ?? (((seed * 0.37) % 1) - 0.5) * 0.7;

/** The worlds of a system, each in the rectangle of the screen that it covers. */
export function createWorlds(
	renderer: WebGLRenderer,
	geometry: BufferGeometry,
	grain: Data3DTexture,
	camera: Camera,
) {
	const skins = createSkins(renderer, geometry, camera);
	const made = (variant: string): Plane =>
		createPlane(
			geometry,
			order,
			worldFragment,
			{
				grain: { value: grain },
				disc: { value: new Vector4() },
				away: { value: 1 },
				pixel: { value: 0 },
				turned: { value: new Matrix3() },
				axis: { value: new Vector3() },
				light: { value: new Vector3() },
				sunlight: { value: new Vector3() },
				others: {
					value: Array.from({ length: CASTERS }, () => new Vector4()),
				},
				look: { value: new Vector4() },
				air: { value: new Vector4() },
				shell: { value: new Vector4() },
				ring: { value: new Vector4() },
				dust: { value: new Vector3() },
				ember: { value: new Vector3() },
				gloom: { value: new Vector3() },
				marks: { value: new Vector2() },
				lamp: { value: new Vector3() },
				aurora: { value: new Vector3() },
				bolts: { value: [new Vector4(), new Vector4()] },
				clock: { value: 0 },
				age: { value: 0 },
				skin: { value: null },
				lamps: { value: null },
			},
			"cover",
			Object.fromEntries(variant.split(" ").map((name) => [name, ""])),
		);
	const planes = Array.from({ length: WORLD_COUNT }, () =>
		Object.fromEntries(variants.map((variant) => [variant, made(variant)])),
	);
	const all = planes.flatMap((slot) => Object.values(slot));
	const sizes: number[] = [];

	return {
		meshes: all.map(({ mesh }) => mesh),
		skins,
		/** Paints on at the pictures of the worlds' surfaces. */
		follow(
			frame: SpaceFrame,
			layout: Layout,
			view: SpaceCamera,
			height: number,
		) {
			sizes.length = 0;
			for (const body of layout.worlds) sizes.push(shown(view, body)?.r ?? 0);
			skins.follow(
				frame.system,
				sizes,
				height,
				frame.arrival > 0,
				!frame.moving,
			);
		},
		draw(
			system: StarSystem,
			layout: Layout,
			view: SpaceCamera,
			from: Vec3,
			frame: SpaceFrame,
			sunlight: Vec3,
			/** What the whole sky sheds on what the star does not light. */
			gloom: Vec3,
			present: number,
			height: number,
			/** One of the worlds that is drawn elsewhere; -1 for none. */
			without: number,
		) {
			for (const { mesh } of all) mesh.visible = false;
			if (present <= 0) return;
			const ways = layout.worlds.map((body) => minus(body.at, from));
			const far = ways.map((way) => Math.hypot(...way));
			const rank = [...far.keys()].sort((a, b) => far[b]! - far[a]!);
			system.worlds.forEach((world, slot) => {
				const body = layout.worlds[slot]!;
				const skin = skins.of(slot);
				const spot = shown(view, body, from);
				const away = far[slot]! / body.radius;
				// None of it from inside the ball, or before its picture is painted.
				if (
					slot === without ||
					!skin ||
					!spot ||
					away < 1.02 ||
					spot.r * height < 0.6
				)
					return;
				const { mesh, uniforms, put } = planes[slot]![variantOf(world)]!;
				const { ring, air } = world;
				const reach = ring
					? ring.outer / Math.sqrt(Math.max(0.05, 1 - (ring.outer / away) ** 2))
					: 1 + (air?.height ?? 0) * 9 + 0.01;
				put(spot.x, spot.y, spot.r * reach, spot.r * reach, view.aspect);
				if (!mesh.visible) return;
				mesh.renderOrder = order + rank.indexOf(slot) * 0.1;
				const pixel = 2 / height;
				uniforms.disc!.value.set(spot.x, spot.y, spot.r, present * skins.fade);
				uniforms.away!.value = away;
				uniforms.pixel!.value = pixel;
				const axes = ballAxes(ways[slot]!);
				// The world keeps its axis as the viewer passes: it is set by where it stood at first.
				const open = openOf(world);
				const first = ballAxes(body.at);
				const pole = along(axes, outOf(first, axisOf(world.lean, open)));
				const level = unit(minus([0, 0, 1], times(pole, pole[2])));
				const third = cross(pole, level);
				const turn = (world.spin * frame.clock) % (Math.PI * 2);
				const c = Math.cos(turn);
				const s = Math.sin(turn);
				// Rows: the picture's own x, its pole, and its z, in the world's axes.
				uniforms.turned!.value.set(
					c * third[0] + s * level[0],
					c * third[1] + s * level[1],
					c * third[2] + s * level[2],
					...pole,
					c * level[0] - s * third[0],
					c * level[1] - s * third[1],
					c * level[2] - s * third[2],
				);
				uniforms.axis!.value.set(...pole);
				const light = along(axes, unit(minus(layout.sun.at, body.at)));
				uniforms.light!.value.set(...light);
				uniforms
					.aurora!.value.set(...(world.aurora?.colour ?? dark))
					.multiplyScalar((world.aurora?.strength ?? 0) * brightestAurora);
				for (const which of [0, 1] as const)
					uniforms.bolts!.value[which].set(
						...stormAt(world.seed, which, world.lightning, light, frame.clock),
					);
				uniforms.sunlight!.value.set(...sunlight);
				const casters = uniforms.others!.value as Vector4[];
				for (const caster of casters) caster.set(0, 0, 0, 0);
				let cast = 0;
				layout.worlds.forEach((other, at) => {
					if (at === slot || cast >= CASTERS) return;
					const to = along(axes, minus(other.at, body.at));
					casters[cast++]!.set(
						to[0] / body.radius,
						to[1] / body.radius,
						to[2] / body.radius,
						other.radius / body.radius,
					);
				});
				uniforms.look!.value.set(
					world.seed,
					// Painted to read from far off: seen near, the same slopes would look moulded.
					world.relief * (1 - 0.5 * Math.min(1, Math.max(0, spot.r - 0.5))),
					world.clouds,
					world.gloss,
				);
				uniforms.air!.value.set(...(air?.colour ?? dark), air?.depth ?? 0);
				uniforms.shell!.value.set(
					(air?.height ?? 0.01) * (cloudy.has(world.kind) ? 1 : 0.4),
					air?.darkening ?? 1,
					skin.width,
					open,
				);
				uniforms.ring!.value.set(
					ring?.inner ?? 0,
					ring?.outer ?? 0,
					ring?.open ?? 0,
					ring?.opacity ?? 0,
				);
				uniforms.dust!.value.set(...(ring?.colour ?? dark));
				uniforms.ember!.value.set(...(world.ember ?? dark));
				uniforms.gloom!.value.set(...gloom);
				uniforms.marks!.value.set(
					pitted.has(world.kind) ? 0.25 + 0.5 * world.shape.craters : 0,
					world.kind === "ice" ? world.shape.twist : 0,
				);
				uniforms.lamp!.value.set(
					...((skin.lamps && world.towns?.light) || dark),
				);
				uniforms.clock!.value = frame.clock;
				uniforms.age!.value = frame.age;
				uniforms.skin!.value = skin.ground.texture;
				uniforms.lamps!.value = (skin.lamps ?? skin.ground).texture;
			});
		},
		dispose() {
			skins.dispose();
			for (const plane of all) plane.dispose();
		},
	};
}

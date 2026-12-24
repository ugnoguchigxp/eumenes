import {
	Matrix4,
	PerspectiveCamera,
	Scene,
	Vector3,
	type WebGLRenderer,
} from "three";
import { createSceneBirds } from "../../../parts/birds/three";
import type { Atmosphere } from "../../../parts/climate/atmosphere";
import { drawAhead, pause } from "../../../parts/compile-ahead";
import type { TreeKit } from "../../../parts/trees/kit";
import type { TreeStock } from "../../../parts/trees/stock";
import { mix, smooth } from "../../../parts/vector";
import type { Look } from "../../../parts/vision/kinds";
import { AHEAD } from "../shadows";
import { createWalker, type Pose } from "../walker";
import { walkHaunt, walkPassage } from "./birds";
import { createGround } from "./ground";
import { groveOf, groves } from "./groves";
import type { Land } from "./land";
import { createLooks, UNTIL } from "./looks";
import { walkRanges } from "./ranges";
import { bare } from "./soil";
import { createStands } from "./stands";
import { TREE_STRIDE } from "./trees";
import { natureWay } from "./way";

const FOV = 55;
/** The whole trees are listed again after the walker has gone this far, or turned so far (radians). */
const REFILL = 2;
const RETURN = 0.15;
/** Metres to the side of the view, and behind it, within which a tree is still drawn; beyond, only its shadow is. */
const ASIDE = 14;
/** The scene's origin is moved to the walker after this many metres, so that the numbers stay small. */
const REBASE = 1500;
/** Milliseconds a moving frame may spend making what lies ahead. */
const BUDGET = 6;
/** The same before the first picture, while nothing shows. */
const TURN = 12;
/** Metres round the middle of the shadows (AHEAD of the walker) within which things throw them. */
const CASTING = 40;

/** What closes over the walker, 0 to 1 each: leaves, how far `golden` ones that the day shines through, rock, a tunnel. */
type Shade = Record<"leaves" | "golden" | "rock" | "inside", number>;
/**
 * A light seen by eyes that have got used to the night, or to the shade. Under leaves it is green besides; what rock
 * shuts out of the sky takes no colour, and less of it is made up for, or the rock itself would look flat. Snow lying
 * all about throws the sky's light back up.
 */
function used(
	light: Atmosphere,
	{ leaves, golden, rock, inside }: Shade,
): Atmosphere {
	const day = 1 - light.night;
	const much =
		(1 +
			(0.72 * leaves + 0.3 * rock * (1 - leaves) + 0.5 * golden) * day +
			0.35 * light.cover * day +
			1.2 * light.night) *
		(1 - 0.62 * inside);
	const glow = 0.8 * golden * day;
	const tinted = (
		colour: Atmosphere["skyAmbient"],
		tint: readonly [number, number, number],
	) =>
		colour.map(
			(v, i) => v * much * (1 + leaves * tint[i]!),
		) as unknown as Atmosphere["skyAmbient"];
	return {
		...light,
		skyAmbient: tinted(light.skyAmbient, [glow, 0.03 + 0.6 * glow, -0.07]),
		groundAmbient: tinted(light.groundAmbient, [
			0.05 + glow,
			0.08 + 0.6 * glow,
			-0.12,
		]),
	};
}

/** Keeps the trees that are near enough to be built whole planted in the kit: in view, or for their shadows. */
function createNearTrees(kit: TreeKit) {
	let at = "";
	type List = { x: number; z: number; trees: readonly number[] };
	return {
		keep(
			{ eye, yaw }: Pose,
			base: readonly [number, number],
			aspect: number,
			changes: number,
			lists: () => List[],
		) {
			const now = [
				Math.round(eye[0] / REFILL),
				Math.round(eye[2] / REFILL),
				Math.round(yaw / RETURN),
				aspect,
				changes,
				kit.draws.length,
				...base,
			].join();
			if (now === at) return;
			at = now;
			const spread = Math.tan((FOV * Math.PI) / 360) * aspect + RETURN * 2;
			const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
			const seen: number[] = [];
			const unseen: number[] = [];
			for (const { x: x0, z: z0, trees } of lists())
				for (let t = 0; t < trees.length; t += TREE_STRIDE) {
					const x = x0 + trees[t + 1]!;
					const z = z0 + trees[t + 3]!;
					const [dx, dz] = [x - eye[0], z - eye[2]];
					const far = Math.hypot(dx, dz);
					const ahead = dx * c + dz * s;
					const aside = Math.abs(dz * c - dx * s);
					const whole = far < UNTIL + 1.5 * REFILL;
					if (!whole && Math.hypot(ahead - AHEAD, aside) > CASTING) continue;
					const shown =
						whole &&
						ahead > -ASIDE &&
						aside < ASIDE + Math.max(0, ahead) * spread;
					const model = trees[t]!;
					if (!kit.has(model)) continue;
					(shown ? seen : unseen).push(
						model,
						x - base[0],
						trees[t + 2]!,
						z - base[1],
						trees[t + 4]! / kit.heightOf(model),
						trees[t + 5]!,
						trees[t + 6]!,
						trees[t + 7]!,
					);
				}
			kit.plant(
				[...seen, ...unseen],
				eye[0] - base[0],
				eye[2] - base[1],
				{ about: REFILL, base },
				seen.length,
			);
		},
	};
}

/** All that is drawn of one land; another when the walk starts again elsewhere. */
function createCountry(
	scene: Scene,
	land: Land,
	looks: ReturnType<typeof createLooks>,
) {
	const ranges = walkRanges(land);
	const ground = createGround(scene, land, ranges, looks);
	const stands = createStands(scene, land, looks);
	const soil = bare();
	return {
		land,
		ranges,
		ground,
		stands,
		/**
		 * How far trees close over the way at `s`, how far such as turn and are bare in winter, how far rock does, and
		 * how far one is in a tunnel there, 0 to 1.
		 */
		shade(s: number) {
			let trees = 0;
			let rock = 0;
			let broadleaf = 0;
			for (const d of [-4, 2, 8, 14, 20]) {
				const p = land.route.at(Math.max(0, s + d));
				const visit = land.route.visitAt(p.s);
				const { scene: name, from, to } = visit;
				if (name === "cutting")
					rock += 0.14 * smooth(0, 9, Math.min(p.s - from, to - p.s));
				const { woods } = land.soil(p.x, p.z, soil);
				trees += woods / 5;
				if (!groves[groveOf(visit).name].evergreen) broadleaf += woods / 5;
			}
			const { lid } = land.plan(land.route.visitAt(s));
			const inside = lid
				? smooth(-1, 5, Math.min(s - lid.from, lid.to - s))
				: 0;
			return {
				trees: smooth(0.1, 0.6, trees),
				broadleaf: smooth(0.1, 0.6, broadleaf),
				rock: smooth(0.1, 0.6, rock),
				inside,
			};
		},
		dispose() {
			ground.dispose();
			stands.dispose();
		},
	};
}

/**
 * The walk's picture in the natural land: the sky, the ground in rings, the sea, the path and what stands by it in
 * the scenes ahead (./sets/), the trees, and the rain or snow, seen from the walker's eyes. three.js is loaded only
 * for this theme.
 */
export function createNatureScene(
	renderer: WebGLRenderer,
	first: Land,
	trees: TreeStock,
	look?: Readonly<Look>,
) {
	const scene = new Scene();
	const camera = new PerspectiveCamera(FOV, 1, 0.15, 16000);
	camera.rotation.order = "YXZ";
	const looks = createLooks(scene, renderer, trees, look);
	const { shared, skyUniforms, mountains, kit, weather, sky, grass, water } =
		looks;
	let country = createCountry(scene, first, looks);
	const birds = createSceneBirds({
		uniforms: shared,
		passage: walkPassage,
		seed: first.seed,
	});
	scene.add(birds.group);
	let nearTrees = createNearTrees(kit);
	const base: [number, number] = [0, 0];
	const forward = new Vector3();
	const turning = new Matrix4();
	const unproject = new Matrix4();
	let ready = false;
	/** What the walk will be seen from first, while all that is seen from there is being made. */
	let raising: { from: number } | undefined;
	/** The big mountains, which every land has in common, are made. */
	let raised = false;
	let disposed = false;
	let [width, height] = [1, 1];

	/** Makes what is to be seen from `pose` and still lacks, for so many milliseconds. Returns whether all is there. */
	function keep({ eye, walked }: Pose, longest: number) {
		const { land, ground, stands, ranges } = country;
		if (Math.hypot(eye[0] - base[0], eye[2] - base[1]) > REBASE) {
			base[0] = Math.round(eye[0] / 100) * 100;
			base[1] = Math.round(eye[2] / 100) * 100;
			ground.rebase(...base);
			stands.rebase(...base);
			shared.uBase!.value = [...base];
		}
		const began = performance.now();
		const enough = () => performance.now() - began > longest;
		mountains.range.aim(ranges, eye[0], eye[2], ...base);
		// (What stands nearest is wanted soonest; the ground takes little.)
		const laid = ground.keep(eye[0], eye[2], enough);
		const stood = stands.keep(walked, eye[0], enough);
		land.route.forget(walked);
		// (The kinds of tree that are new there, one to a picture.)
		const grown = kit.come(longest === BUDGET ? 1 : undefined);
		return laid && stood && grown;
	}
	/** Has all made that the first picture shows, bit by bit: the page goes on meanwhile. */
	async function prepare(start: { from: number }, light: Atmosphere) {
		const first = () =>
			createWalker(natureWay(country.land), start.from).pose(0, true);
		const left = () => disposed || raising !== start;
		while (!left() && !keep(first(), TURN)) await pause();
		if (left()) return false;
		await drawAhead(renderer, () => draw(first(), 0, light, true));
		return !left();
	}

	/** One picture from `pose`, in `light`, at `clock` seconds; with `still` everything is made at once. */
	function draw(
		pose: Pose,
		clock: number,
		outside: Atmosphere,
		still: boolean,
		dt = 0,
	) {
		const { eye, walked } = pose;
		const { land, ground, stands } = country;
		keep(pose, still ? Infinity : BUDGET);

		camera.position.set(eye[0] - base[0], eye[1], eye[2] - base[1]);
		// three.js looks down −z; the walk's yaw turns from +x towards +z.
		camera.rotation.set(pose.pitch, -pose.yaw - Math.PI / 2, pose.roll);
		camera.updateMatrixWorld();
		camera.getWorldDirection(forward);
		turning.extractRotation(camera.matrixWorld);
		unproject.copy(camera.projectionMatrixInverse).premultiply(turning);
		skyUniforms.uUnproject.value.copy(unproject);
		nearTrees.keep(
			pose,
			base,
			camera.aspect,
			ground.changes + stands.changes,
			() => [...ground.woods(), ...stands.woods()],
		);

		const { trees, broadleaf, rock, inside } = country.shade(walked);
		// (Bare branches shut out little of the sky.)
		const leaves = Math.max(0, trees - 0.85 * broadleaf * outside.bare);
		const golden = broadleaf * outside.autumn * (1 - 0.8 * outside.bare);
		const light = used(outside, { leaves, golden, rock, inside });
		const under = Math.max(leaves, rock);
		const views = land.viewsAt(eye[0]);
		looks.light(light, clock, under, views);
		mountains.skyline.come(clock, still);
		grass.update({
			eye: [eye[0], eye[2]],
			forward: [forward.x, forward.z],
			base,
			ground: ground.meadow,
		});
		stands.show(camera.position.x, camera.position.z);
		kit.closeUp(camera);
		kit.blow(light, clock, still, (still && look?.vision) || weather.vision);
		kit.paint("", clock, still);
		looks.shadows.update(
			camera.position,
			forward,
			base,
			light,
			stands.casters(
				camera.position.x + forward.x * AHEAD,
				camera.position.z + forward.z * AHEAD,
				CASTING,
			),
		);
		const low = 1 - smooth(0.3, 0.8, light.sun[1]);
		looks.shafts.aim(
			camera,
			under *
				(1 - inside) *
				mix(0.35, 1, low) *
				(1 - light.night) *
				// (Bare branches part the light into no shafts.)
				(1 - 0.8 * light.bare),
		);
		const seen = {
			// (The sky is as it is, whatever one's eyes have got used to.)
			light: outside,
			ray: unproject,
			eye,
			seed: land.seed,
			clock,
			still,
		};
		sky.render(seen);
		looks.cloudSea.render(scene, camera, seen, stands.clouded(walked));
		const shore = views.shore - eye[2] * views.side;
		water.update(
			base,
			[camera.position.x, eye[1], camera.position.z],
			clock,
			light,
			{
				sea: views.sea > 0 ? Math.max(0, shore) : Infinity,
				river: land.route
					.between(Math.max(0, walked - 90), walked + 200)
					.some((v) => v.scene === "pond")
					? 5
					: Infinity,
			},
		);
		birds.update(
			{
				eye,
				forward: [Math.cos(pose.yaw), Math.sin(pose.yaw)],
				half: Math.atan(Math.tan((FOV * Math.PI) / 360) * camera.aspect),
				velocity: [pose.velocity[0], pose.velocity[2]],
			},
			walkHaunt(land, eye[0], under, light),
			still ? 0 : dt,
		);
		weather.render(scene, camera, light, clock, {
			origin: eye,
			velocity: pose.velocity,
			speed: pose.speed,
			dt,
			still,
			tunnel: inside,
		});
	}
	return {
		resize(w: number, h: number, pixels: number) {
			[width, height] = [w, h].map((n) => Math.max(1, Math.round(n))) as [
				number,
				number,
			];
			renderer.setPixelRatio(pixels);
			renderer.setSize(width, height, false);
			camera.aspect = width / height;
			camera.updateProjectionMatrix();
			weather.resize(width, height, pixels);
		},
		/** Whether the big mountains and all the card needs are made. */
		get ready() {
			return ready;
		},
		/** Has them made, while the page goes on, for a picture in `light` from `from` metres along. */
		raise(
			done: () => void,
			failed: () => void,
			light: Atmosphere,
			from: number,
		) {
			if (raising) {
				raising.from = from;
				return;
			}
			const start = (raising = { from });
			const make = () =>
				prepare(start, light).then(
					(whole) => {
						if (!whole) return;
						ready = true;
						done();
					},
					() => {
						if (!disposed) failed();
					},
				);
			if (raised) return void make();
			mountains.raise(() => {
				if (disposed) return;
				// (Its far mountains come last, and wake a resting loop.)
				if (raised) return done();
				raised = true;
				void make();
			}, failed);
		},
		draw,
		/** Lets everything of the old land go; `next` has to be raised in its turn before it can be drawn. */
		restart(next: Land) {
			ready = false;
			raising = undefined;
			country.dispose();
			country = createCountry(scene, next, looks);
			country.ground.rebase(...base);
			country.stands.rebase(...base);
			nearTrees = createNearTrees(kit);
			grass.reset();
			birds.clear(next.seed);
		},
		/** Metres to the nearest bird in the picture, for tests. */
		get nearestBird() {
			return birds.nearest;
		},
		/** How many ground tiles and scenes are kept, for tests. */
		get kept() {
			return { tiles: country.ground.count, scenes: country.stands.count };
		},
		dispose() {
			disposed = true;
			country.dispose();
			birds.dispose();
			looks.dispose();
		},
	};
}
export type NatureScene = ReturnType<typeof createNatureScene>;

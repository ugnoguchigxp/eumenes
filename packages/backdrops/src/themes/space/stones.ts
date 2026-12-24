import {
	BoxGeometry,
	Color,
	Float32BufferAttribute,
	Group,
	InstancedMesh,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	Object3D,
	Quaternion,
	Vector3,
} from "three";
import {
	asteroids,
	loadRock,
	spaceRocks,
	type SpaceRock,
} from "../../parts/craft/load";
import type { PropShape } from "../../parts/megacity/load";
import {
	ballAxes,
	minus,
	project,
	times,
	toView,
	unit,
	type SpaceCamera,
	type Vec3,
} from "./camera";
import { dress, placed } from "./dress";
import { BELT_PACE, type Rock, type StandingBelt } from "./extras";
import { coasting, shown, type Layout } from "./layout";
import type { StarSystem } from "./systems";
import { hidden, rushed, shell } from "./traffic";
import type { SpaceFrame } from "./voyage";

/** Behind the craft that stand at the worlds' distance (kilometres). */
const moonAway = shell * 1.5;
/** Radians a second. */
const moonTurns = 0.004;
/** Which way its broken side looks, from the front round to the right (scripts/craft/build.py). */
const brokenSide = 0.28;
/** The largest number of rocks drawn from one model at each distance. */
const room = { near: 5, mid: 70 };

/** The moon that something has struck; -1 where a system has none. */
export const brokenIn = ({ worlds }: StarSystem) =>
	worlds.findIndex((world) => world.broken);

/**
 * What is modelled in stone: the rocks of a belt, and a broken moon. The models come one by one
 * after the first picture, and one that has come is first used where nobody sees the change: inside
 * a tunnel. Until then the belt shows only its grains and the moon is whole.
 */
export function createStones() {
	const group = new Group();
	const nothing = { value: new Vector3() };
	const stone = new MeshStandardMaterial({
		vertexColors: true,
		roughness: 1,
		metalness: 0,
	});
	// It fades as the worlds do when the viewer sets off; nothing else here is seen through.
	const moonStone = new MeshStandardMaterial({
		vertexColors: true,
		roughness: 1,
		metalness: 0,
		transparent: true,
	});
	dress(stone, nothing, true);
	dress(moonStone, nothing, true);
	const fresh = new Map<SpaceRock, PropShape>();
	const shapes = new Map<SpaceRock, PropShape>();
	/** The rocks of one kind at one distance, and which of the belt's they are. */
	let sets: { mesh: InstancedMesh; rocks: Rock[] }[] = [];
	let moon: Mesh | undefined;
	/** The belt that `sets` are of; undefined when they have to be made anew whatever comes. */
	let shownBelt: StandingBelt | null | undefined;
	let samples: Object3D | undefined;
	let gone = false;
	const discard = (shape: PropShape) => {
		for (const part of Object.values(shape)) part.dispose();
	};
	const matrix = new Matrix4();
	const basis = new Matrix4();
	const at = new Vector3();
	const axis = new Vector3();
	const size = new Vector3();
	const turn = new Quaternion();
	const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
	const colour = new Color();

	/** One rock after another of each model that has come; those of one that has not take another's shape. */
	function fill(belt: StandingBelt | null) {
		shownBelt = belt;
		for (const { mesh } of sets) {
			group.remove(mesh);
			mesh.dispose();
		}
		sets = [];
		const there = asteroids.filter((name) => shapes.has(name));
		if (!belt || !there.length) return;
		for (const [i, name] of there.entries())
			for (const distance of ["near", "mid"] as const) {
				const rocks = belt.rocks
					.filter(
						(rock) =>
							rock.near === (distance === "near") &&
							rock.model % there.length === i,
					)
					.slice(0, room[distance]);
				if (!rocks.length) continue;
				const mesh = new InstancedMesh(
					shapes.get(name)![distance],
					stone,
					rocks.length,
				);
				mesh.frustumCulled = false;
				mesh.renderOrder = 6;
				rocks.forEach(({ shade: [light, warm] }, at) =>
					mesh.setColorAt(
						at,
						colour.setRGB(light * (1 + warm), light, light * (1 - warm * 1.4)),
					),
				);
				group.add(mesh);
				sets.push({ mesh, rocks });
			}
	}

	return {
		group,
		/** One of each make-up, for their programs to be built beforehand. */
		prepare() {
			const box = new BoxGeometry(1, 1, 1);
			const count = box.getAttribute("position").count;
			// Four numbers to a colour, as the models have: it makes another program.
			box.setAttribute(
				"color",
				new Float32BufferAttribute(new Float32Array(count * 4).fill(1), 4),
			);
			const many = new InstancedMesh(box, stone, 1);
			many.setColorAt(0, colour.setRGB(1, 1, 1));
			samples = new Group().add(many, new Mesh(box, moonStone));
			samples.visible = false;
			group.add(samples);
		},
		prepared() {
			if (!samples) return;
			group.remove(samples);
			samples.traverse((part) => {
				if (part instanceof InstancedMesh) part.dispose();
				if (part instanceof Mesh) part.geometry.dispose();
			});
			samples = undefined;
		},
		/** Fetches the models, one after the other. One that cannot be had is done without. */
		async load() {
			for (const name of spaceRocks) {
				if (gone) return;
				try {
					const shape = await loadRock(name);
					if (gone) discard(shape);
					else fresh.set(name, shape);
				} catch (error) {
					console.warn("voyage: a rock could not be fetched", name, error);
				}
			}
		},
		/** Takes what has come into use, in a frame in which nobody sees it. */
		adopt(frame: SpaceFrame) {
			if (!fresh.size || (frame.moving && frame.arrival > 0)) return;
			for (const [name, shape] of fresh) shapes.set(name, shape);
			fresh.clear();
			if (!moon && shapes.has("shattermoon")) {
				moon = new Mesh(shapes.get("shattermoon")!.near, moonStone);
				moon.frustumCulled = false;
				moon.renderOrder = 6;
				moon.visible = false;
				group.add(moon);
			}
			shownBelt = undefined;
		},
		/** The world that is drawn here and not as a ball; -1 for none. */
		instead: (system: StarSystem) => (moon ? brokenIn(system) : -1),
		draw(
			frame: SpaceFrame,
			system: StarSystem,
			layout: Layout,
			belt: StandingBelt | null,
			view: SpaceCamera,
			from: Vec3,
			/** How much of the worlds shows, 0 to 1. */
			present: number,
		) {
			if (shownBelt !== belt) fill(belt);
			const out = hidden(frame);
			const way = coasting(frame) * BELT_PACE;
			for (const { mesh, rocks } of sets) {
				mesh.visible = !out;
				if (out) continue;
				rocks.forEach((rock, i) => {
					const { at: first, axis: about, half } = rock;
					const far = Math.hypot(...first);
					placed(minus(first, [0, 0, way + rushed(frame) * far]), at);
					// Beside the viewer it is out of the area: nothing of it to draw.
					size.setScalar(at.z < 0 ? half : 0);
					turn.setFromAxisAngle(
						axis.set(...about),
						rock.turn + rock.rate * frame.age,
					);
					mesh.setMatrixAt(i, matrix.compose(at, turn, size));
				});
				mesh.instanceMatrix.needsUpdate = true;
			}
			if (!moon) return;
			moon.visible = false;
			const slot = brokenIn(system);
			const body = layout.worlds[slot];
			const world = system.worlds[slot];
			if (!body || !world || out || present <= 0) return;
			const spot = shown(view, body, from);
			if (!spot) return;
			moon.visible = true;
			moonStone.opacity = present;
			const towards = minus(body.at, from);
			const near = times(towards, moonAway / Math.hypot(...towards));
			placed(near, moon.position);
			moon.scale.setScalar((spot.r / view.focal) * project(view, near)!.depth);
			const axes = ballAxes(body.at);
			basis.makeBasis(
				placed(axes.right, x),
				placed(axes.up, y),
				placed(axes.back, z),
			);
			// Its broken side turned to where the light comes from.
			const [sunX] = toView(view, unit(minus(layout.sun.at, body.at)));
			const yaw = sunX > 0 ? 0 : 2 * brokenSide - Math.PI;
			moon.quaternion
				.setFromRotationMatrix(basis)
				.multiply(turn.setFromAxisAngle(axis.set(0, 0, 1), world.lean))
				.multiply(
					turn.setFromAxisAngle(axis.set(0, 1, 0), yaw + frame.age * moonTurns),
				);
			// The ground's own colour, as light: the model gives how bright it is.
			const paint = world.paint[0];
			const mean = (paint[0] + paint[1] + paint[2]) / 3;
			moonStone.color.setRGB(
				...(paint.map((channel) => (channel / mean) ** 1.6) as [
					number,
					number,
					number,
				]),
			);
		},
		dispose() {
			gone = true;
			fill(null);
			for (const list of [fresh, shapes])
				for (const shape of list.values()) discard(shape);
			fresh.clear();
			shapes.clear();
			stone.dispose();
			moonStone.dispose();
		},
	};
}

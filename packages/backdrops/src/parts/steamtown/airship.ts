import {
	BoxGeometry,
	Group,
	LatheGeometry,
	Mesh,
	ShaderMaterial,
	TorusGeometry,
	Vector2,
	Vector3,
	type IUniform,
} from "three";
import type { Company } from "../megacity/town";
import { randomOf } from "../megacity/writer";
import { shipFragment, shipVertex } from "./air-glsl";
import type { District, TownRoad } from "./kinds";
import { MOORED, engineOf } from "./square";

/** Metres from its nose to its tail, and round its middle from there to its skin. */
const LONG = 64;
const THICK = 8;
/** Its way over the town is laid through a point for every so many metres of the road, and it keeps so many ahead, so high. */
const EVERY = 620;
const AHEAD = 330;
const HIGH = 74;

/** Fuller towards its nose, drawn out to its tail; turned round x. */
function hull(long: number, thick: number) {
	const outline = Array.from({ length: 21 }, (_, i) => {
		const t = i / 20;
		return new Vector2(
			thick * Math.sin(Math.PI * t ** 0.82) ** 0.62 + 0.01,
			(0.5 - t) * long,
		);
	});
	// (From below upwards, for its faces to look out.)
	return new LatheGeometry(outline.reverse(), 24).rotateZ(-Math.PI / 2);
}

/** The other one, tied up: as large as this next to it, and seen from so many metres before its tower to so many beyond. */
const SMALL = 0.8;
const SEEN = [340, 40] as const;
/** How far it points away from the way on, over the square's open side: clear of the tower and of what ends the street. */
const ASIDE = 0.6;

/** Two airships: one over the street, far off, on its slow way over the town, and one tied to the square's tower by its nose. */
export function createAirships(
	uniforms: Record<string, IUniform>,
	first: TownRoad,
): Company<District> {
	let road = first;
	const material = (tone: Vector3, car: number) =>
		new ShaderMaterial({
			uniforms: { ...uniforms, uTone: { value: tone }, uCar: { value: car } },
			vertexShader: shipVertex,
			fragmentShader: shipFragment,
		});
	const cloth = material(new Vector3(0.42, 0.4, 0.31), 0);
	const wood = material(new Vector3(0.3, 0.18, 0.11), 1);
	const light = material(new Vector3(1, 0.68, 0.36), 2);
	const body = hull(LONG, THICK);
	const cabin = hull(24, 1.8);
	const fin = new BoxGeometry(9, 10, 0.3).translate(-LONG / 2 + 7, 6, 0);
	// It has no propeller: only three rings that glow.
	const rings = [-19, 14, 20].map((x) =>
		new TorusGeometry(1.7, 0.16, 6, 20)
			.rotateX(Math.PI / 2)
			.translate(x, -THICK - 0.9, 0),
	);
	const built = () => {
		const ship = new Group();
		const car = new Mesh(cabin, wood);
		car.position.y = -THICK - 1.4;
		ship.add(new Mesh(body, cloth), car);
		for (const ring of rings) ship.add(new Mesh(ring, light));
		for (let i = 0; i < 4; i++) {
			const one = new Mesh(fin, cloth);
			one.rotation.x = Math.PI / 4 + (i * Math.PI) / 2;
			ship.add(one);
		}
		for (const part of ship.children) part.frustumCulled = false;
		return ship;
	};
	const [ship, moored] = [built(), built()];
	moored.scale.setScalar(SMALL);
	/** Hangs the other one from the next tower. */
	const moor = (
		here: number,
		clock: number,
		base: readonly [number, number],
	) => {
		const seg = road
			.stretches(Math.max(0, here - SEEN[1]), here + SEEN[0])
			.find(
				({ district, bend, from, to }) =>
					district === "place" &&
					!bend &&
					engineOf({ from, to }) > here - SEEN[1],
			);
		moored.visible = !!seg;
		if (!seg) return;
		const nose = road.at(engineOf(seg));
		// The wind turns it a little about its nose.
		const heading =
			nose.heading + seg.open * ASIDE + Math.PI + 0.03 * Math.sin(clock * 0.07);
		const back = (LONG / 2) * SMALL;
		moored.position.set(
			nose.x - Math.cos(heading) * back - base[0],
			nose.y + MOORED + 0.25 * Math.sin(clock * 0.19),
			nose.z - Math.sin(heading) * back - base[1],
		);
		moored.rotation.set(0, -heading, 0.012 * Math.sin(clock * 0.11));
	};
	/** The points it goes by, each where it was first found: the road behind one is forgotten. */
	const known = new Map<number, readonly [number, number, number]>();
	const marks = (k: number, here: number) => {
		let mark = known.get(k);
		if (!mark) {
			const random = randomOf(road.seed, k, 404);
			const p = road.at(Math.max(0, here - 400, k * EVERY + AHEAD));
			const off = (random() < 0.5 ? -1 : 1) * (25 + random() * 45);
			mark = [
				p.x - Math.sin(p.heading) * off,
				p.y + HIGH + random() * 24,
				p.z + Math.cos(p.heading) * off,
			];
			known.set(k, mark);
			known.delete(k - 5);
		}
		return mark;
	};
	return {
		objects: [ship, moored],
		along(next) {
			road = next;
			known.clear();
		},
		light(_, clock, { here, base }) {
			const turn = Math.floor(here / EVERY);
			const [at, on] = [here / EVERY - turn, [0, 0, 0].map(() => [0, 0])];
			const course = [-1, 0, 1, 2].map((k) => marks(turn + k, here));
			// It goes smoothly from one to the next, and looks where it goes.
			for (let axis = 0; axis < 3; axis++) {
				const [a, b, c, d] = course.map((mark) => mark[axis]!) as [
					number,
					number,
					number,
					number,
				];
				const [p, q, r] = [
					c - a,
					2 * a - 5 * b + 4 * c - d,
					3 * (b - c) + d - a,
				];
				on[axis] = [
					b + (at * (p + at * (q + at * r))) / 2,
					(p + at * (2 * q + 3 * at * r)) / 2,
				];
			}
			const [[x, dx], [y], [z, dz]] = on as [number, number][] as [
				[number, number],
				[number, number],
				[number, number],
			];
			const heading = Math.atan2(dz, dx) + 0.08 * Math.sin(clock * 0.05);
			const aside = 14 * Math.sin(clock * 0.04);
			ship.position.set(
				x - Math.sin(heading) * aside - base[0],
				y + Math.sin(clock * 0.13) * 1.2,
				z + Math.cos(heading) * aside - base[1],
			);
			ship.rotation.set(0, -heading, Math.sin(clock * 0.11) * 0.02);
			moor(here, clock, base);
		},
		dispose() {
			for (const geometry of [body, cabin, fin, ...rings]) geometry.dispose();
			cloth.dispose();
			wood.dispose();
			light.dispose();
		},
	};
}

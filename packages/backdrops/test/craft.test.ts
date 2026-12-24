import {
	Box3,
	Color,
	Mesh,
	MeshStandardMaterial,
	SRGBColorSpace,
	Vector3,
} from "three";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
	craftKinds,
	mooredKinds,
	type CraftKind,
} from "../src/parts/craft/kinds";
import {
	SWARM_INNER,
	buildCraft,
	buildMoorings,
	disposeCraft,
} from "../src/parts/craft/three";
import {
	asteroids,
	fitted,
	spaceRocks,
	type SpaceRock,
} from "../src/parts/craft/load";
import { readProp } from "../src/parts/megacity/load";
import { SWARM_STAR } from "../src/themes/space/layout";
import { ALL, MOST, specs } from "../scripts/craft/specs";

const parts = join(import.meta.dirname, "../src/parts");
const rockFile = (name: SpaceRock) => join(parts, `craft/assets/${name}.glb`);

function meshes(kind: CraftKind, design: number) {
	const craft = buildCraft(kind, design);
	const list: Mesh[] = [];
	craft.traverse((node) => {
		if (node instanceof Mesh) list.push(node);
	});
	return { craft, list };
}

/** Every corner of every face of the craft, after it has been fitted to the common size. */
function corners(list: Mesh[]) {
	return list.flatMap((mesh) => [
		...mesh.geometry.getAttribute("position").array,
	]);
}

test("every craft is built to the common frame: middle at the origin, longest side 2, light kept low", () => {
	for (const kind of craftKinds)
		for (let design = 0; design < 12; design++) {
			const { craft, list } = meshes(kind, design * 7919 + 13);
			if (kind === "Swarm" || kind === "Gate") {
				// Round its star or its opening at the origin: the farthest part 1 away, and of a
				// swarm, no collector inside the star.
				let near = Infinity;
				let far = 0;
				const points = corners(list);
				for (let i = 0; i < points.length; i += 3) {
					const away = Math.hypot(points[i]!, points[i + 1]!, points[i + 2]!);
					near = Math.min(near, away);
					far = Math.max(far, away);
				}
				expect(far).toBeCloseTo(1, 4);
				if (kind === "Swarm") {
					expect(near).toBeGreaterThan(SWARM_INNER * 0.97);
					expect(near).toBeGreaterThan(SWARM_STAR);
				}
			} else {
				const bounds = new Box3().setFromObject(craft);
				const size = bounds.getSize(new Vector3());
				const middle = bounds.getCenter(new Vector3());
				expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(2, 4);
				expect(middle.length()).toBeLessThan(1e-4);
			}
			// A handful of meshes, one for each finish, and few enough faces for a background.
			expect(list.length).toBeLessThanOrEqual(13);
			const faces = list.reduce(
				(sum, mesh) => sum + mesh.geometry.getAttribute("position").count / 3,
				0,
			);
			// A swarm is many thousand collectors: it may have twice as many.
			expect(faces).toBeLessThan(kind === "Swarm" ? 60000 : 30000);
			expect(corners(list).every(Number.isFinite)).toBe(true);
			for (const mesh of list) {
				const material = mesh.material as MeshStandardMaterial;
				const shine = material.emissive.getRGB(new Color(), SRGBColorSpace);
				for (const channel of [shine.r, shine.g, shine.b])
					expect(channel).toBeLessThanOrEqual(0.651);
			}
		}
}, 60_000);

test("a hull throws back at most six tenths of the light; only windows and engines glare", () => {
	const glaring = new Set<string>();
	let bright = 0;
	for (const kind of craftKinds)
		for (let design = 0; design < 8; design++)
			for (const mesh of meshes(kind, design * 7919 + 13).list) {
				const material = mesh.material as MeshStandardMaterial;
				const { r, g, b } = material.color;
				for (const channel of [r, g, b]) {
					expect(channel).toBeLessThanOrEqual(0.6 + 1e-6);
					bright = Math.max(bright, channel);
				}
				expect(material.metalness).toBeLessThanOrEqual(1);
				expect(material.roughness).toBeGreaterThanOrEqual(0.35);
				expect(material.roughness).toBeLessThanOrEqual(0.8);
				if (material.emissiveIntensity > 1) glaring.add(mesh.name);
			}
	expect(bright).toBeGreaterThan(0.4);
	expect([...glaring].sort()).toEqual(["glass", "glow"]);
}, 60_000);

test("what is moored round a facility keeps its place and size, and has the facility's colours", () => {
	for (const [i, kind] of mooredKinds.entries())
		for (let design = 0; design < 6; design++) {
			const at = [2 + i * 0.1, -0.4, 0.3] as const;
			const model = buildMoorings(design * 7919 + 13, [
				{ kind, at, size: 0.08, turn: [0, 0, 0] },
			]);
			const bounds = new Box3().setFromObject(model);
			const middle = bounds.getCenter(new Vector3());
			expect(middle.distanceTo(new Vector3(...at))).toBeLessThan(0.05);
			const size = bounds.getSize(new Vector3());
			const long = Math.max(size.x, size.y, size.z);
			expect(long).toBeGreaterThan(0.11);
			expect(long).toBeLessThan(0.2);
			const list = model.children as Mesh[];
			let faces = 0;
			for (const mesh of list) {
				faces += mesh.geometry.getAttribute("position").count / 3;
				expect(corners([mesh]).every(Number.isFinite)).toBe(true);
				const facility = meshes("Station", design * 7919 + 13).list.find(
					({ name }) => name === mesh.name,
				);
				if (facility)
					expect((mesh.material as MeshStandardMaterial).color).toEqual(
						(facility.material as MeshStandardMaterial).color,
					);
			}
			// Small on the screen: few faces are enough.
			expect(faces).toBeLessThan(2500);
			disposeCraft(model);
		}
}, 60_000);

test("the same number builds the same craft, and other numbers build others", () => {
	for (const kind of craftKinds) {
		const one = corners(meshes(kind, 4242).list);
		const again = corners(meshes(kind, 4242).list);
		expect(again).toEqual(one);
		// Different numbers give different builds, not one shape in new colours.
		const shapes = new Set<string>();
		for (let design = 0; design < 20; design++) {
			const { craft, list } = meshes(kind, design * 104729 + 1);
			const size = new Box3().setFromObject(craft).getSize(new Vector3());
			const faces = corners(list).length / 9;
			shapes.add(`${size.toArray().map((v) => v.toFixed(2))} ${faces}`);
		}
		expect(shapes.size).toBeGreaterThanOrEqual(17);
	}
}, 60_000);

test("every kind comes in several builds, each of them in turn", () => {
	// The least number of builds each kind shows over sixty numbers.
	const least: Record<CraftKind, number> = {
		Station: 7,
		Cruiser: 5,
		Colony: 6,
		Gate: 6,
		Swarm: 3,
		Shuttle: 5,
		Freighter: 5,
		Courier: 5,
		Tug: 8,
	};
	for (const kind of craftKinds) {
		const styles = new Set<string>();
		for (let design = 0; design < 60; design++)
			styles.add(buildCraft(kind, design * 7919 + 3).userData.style);
		expect(styles.size).toBeGreaterThanOrEqual(least[kind]);
	}
}, 60_000);

test("a gate leaves its middle open for the ship that flies through it", () => {
	// The ship passes through the origin: the opening stays round it whatever the gate's parts.
	for (let design = 0; design < 500; design++) {
		const points = corners(meshes("Gate", design * 2654435761 + 5).list);
		let nearest = Infinity;
		for (let i = 0; i < points.length; i += 3)
			nearest = Math.min(nearest, Math.hypot(points[i]!, points[i + 1]!));
		expect(nearest).toBeGreaterThan(0.55);
	}
}, 60_000);

test("a station's ring lies flat round the Y axis it turns about", () => {
	for (let design = 0; design < 40; design++) {
		const { craft, list } = meshes("Station", design * 17 + 3);
		// The truss is a straight station and the spheres a few points round: they only turn.
		if (["truss", "spheres"].includes(craft.userData.style)) continue;
		const size = new Box3().setFromObject(craft).getSize(new Vector3());
		// Round across X and Z, whichever of its parts reaches farthest.
		expect(Math.max(size.x, size.z)).toBeCloseTo(2, 4);
		expect(Math.abs(size.x - size.z)).toBeLessThan(0.08);
		// Everything at the ring's reach lies in the ring's own plane (or the two planes of two
		// rings): a thin band of heights, wherever the uneven spindle puts its middle.
		const points = corners(list);
		let low = Infinity;
		let high = -Infinity;
		for (let i = 0; i < points.length; i += 3)
			if (Math.hypot(points[i]!, points[i + 2]!) > 0.95) {
				low = Math.min(low, points[i + 1]!);
				high = Math.max(high, points[i + 1]!);
			}
		// One ring is thin; two rings, or a torus with its mirror over it, stand taller. A ring
		// leaned by even 20° would spread over about 0.68.
		const { style } = craft.userData;
		expect(high - low).toBeLessThan(
			style === "double" || style === "torus" ? 0.66 : 0.4,
		);
		expect(high - low).toBeGreaterThan(0);
	}
}, 60_000);

test("ships and the cruiser are the same on both sides, with their engines at the back", () => {
	for (const kind of [
		"Cruiser",
		"Shuttle",
		"Freighter",
		"Courier",
		"Tug",
	] as const)
		for (let design = 0; design < 30; design++) {
			const { craft, list } = meshes(kind, design * 53 + 9);
			// Left and right mirror each other: the corners balance about the middle. Only small
			// machinery may lie unevenly, and a carrier's island stands to one side on purpose.
			const points = corners(list);
			let across = 0;
			for (let i = 0; i < points.length; i += 3) across += points[i]!;
			if (craft.userData.style !== "carrier")
				expect(Math.abs(across / (points.length / 3))).toBeLessThan(0.02);
			const glow = list
				.find((mesh) => mesh.name === "glow")!
				.geometry.getAttribute("position");
			let along = 0;
			for (let i = 0; i < glow.count; i++) along += glow.getZ(i);
			// Forward is −Z: most of the light is the engines', behind the middle.
			expect(along / glow.count).toBeGreaterThan(0.2);
		}
}, 60_000);

test.each(spaceRocks)(
	"%s is small, whole, round its own middle and as large as it is to be",
	async (name) => {
		const bytes = new Uint8Array(readFileSync(rockFile(name)));
		const { size, loose, most } = specs[name];
		expect(bytes.byteLength).toBeLessThanOrEqual(most ?? MOST);
		const shape = fitted(name, await readProp(name, bytes.buffer));
		const counts: number[] = [];
		for (const part of [shape.near, shape.mid, shape.far]) {
			counts.push(part.getIndex()!.count / 3);
			expect(Object.keys(part.attributes).sort()).toEqual([
				"color",
				"normal",
				"position",
			]);
			for (const attribute of Object.values(part.attributes))
				expect([...attribute.array].every(Number.isFinite)).toBe(true);
			// Light and not paint: rock is dark, and nothing of it is white.
			const colour = part.getAttribute("color");
			let sum = 0;
			for (let i = 0; i < colour.count; i++) {
				const light = Math.max(colour.getX(i), colour.getY(i), colour.getZ(i));
				expect(light).toBeLessThanOrEqual(0.6);
				sum += light;
			}
			expect(sum / colour.count).toBeGreaterThan(0.04);
			part.computeBoundingBox();
			const over = part.boundingBox!.getSize(new Vector3()).toArray();
			for (const [k, wanted] of size.entries())
				expect(Math.abs(over[k]! - wanted)).toBeLessThanOrEqual(
					Math.max(loose!, wanted * 0.4),
				);
		}
		const [near, mid, far] = counts as [number, number, number];
		expect(near).toBeLessThanOrEqual(name === "shattermoon" ? 3200 : 1800);
		expect(mid).toBeLessThan(near * 0.4);
		expect(far).toBeLessThan(mid * 0.5);
		const middle = shape.near.boundingBox!.getCenter(new Vector3());
		if (name !== "shattermoon")
			expect(middle.length()).toBeLessThanOrEqual(0.35);
		else {
			// The ball itself is round the origin, 1 to its edge on every side that is still whole.
			const { min, max } = shape.near.boundingBox!;
			for (const edge of [-min.x, -min.y, max.y])
				expect(Math.abs(edge - 1)).toBeLessThan(0.06);
		}
	},
);

test("all that the voyage through space fetches is at most half a megabyte", () => {
	expect(asteroids).toHaveLength(4);
	const files = [
		...spaceRocks.map(rockFile),
		// The viewer's own cockpit and its projector, which the avatar's page brings along.
		...["cockpit", "hologram-base"].map((name) =>
			join(import.meta.dirname, `../../../web/public/avatars/${name}.glb`),
		),
	];
	const sum = files.reduce((all, path) => all + statSync(path).size, 0);
	expect(sum).toBeLessThanOrEqual(ALL);
});

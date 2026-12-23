import { expect, test } from "bun:test";
import { beginningOf } from "../src/themes/walk/beginning";
import { createLand } from "../src/themes/walk/nature/land";
import { createRoute, type Visit } from "../src/themes/walk/nature/route";
import { putUp } from "../src/themes/walk/nature/sets";

/** Metres to either side of the way's middle that are to be free. */
const KEEPS = 0.45;

test("nothing stands on the way nor hangs into it, wherever one sets out", () => {
	const wrong: string[] = [];
	const met = new Set<string>();
	/** The scene one sets out in, for some walks, and the first of each kind of scene and thing. */
	const places: [ReturnType<typeof createLand>, Visit][] = [];
	for (let seed = 1; seed <= 8; seed++) {
		const land = createLand(createRoute(seed));
		const begun = land.route.visitAt(beginningOf(seed));
		places.push([land, begun]);
		for (const visit of land.route.between(0, 9000)) {
			const kind = visit.unique ?? `${visit.scene} ${visit.dress}`;
			if (met.has(kind)) continue;
			met.add(kind);
			places.push([land, visit]);
		}
	}
	expect(met.size).toBeGreaterThan(55);
	for (const [land, visit] of places) {
		const { stage, steps } = putUp(land, visit);
		while (!steps.next().done);
		const name = `${land.seed} ${visit.scene} ${visit.dress} ${visit.unique ?? ""}`;
		for (const { x, z, r, what } of stage.solid) {
			const near = land.route.near(x, z, 12);
			if (near && near.away - r < KEEPS) wrong.push(`${name}: ${what}`);
		}
		for (const { position } of [
			stage.crags.green,
			stage.crags.dry,
			stage.works,
		])
			for (let i = 0; i < position.length; i += 3) {
				const near = land.route.near(position[i]!, position[i + 2]!, 1.2);
				if (!near || near.away > KEEPS) continue;
				const up = position[i + 1]! - near.y;
				if (up > 0.25 && up < 2.1) wrong.push(`${name}: at ${near.s}, ${up}`);
			}
	}
	expect([...new Set(wrong)]).toEqual([]);
}, 120_000);

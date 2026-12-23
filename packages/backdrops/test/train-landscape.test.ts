import { Scene, ShaderMaterial } from "three";
import { expect, test } from "bun:test";
import { Kind, STRIDE } from "../src/parts/buildings/writer";
import { buildChunk, landOf } from "../src/themes/train/city";
import {
	defaultTrainChoice,
	type TrainChoice,
} from "../src/themes/train/environment";
import { createGround } from "../src/themes/train/ground";
import { createLand, WATER } from "../src/themes/train/land";
import {
	createRide,
	createRoute,
	landscapeAt,
	landscapes,
	reliefAt,
} from "../src/themes/train/route";
import {
	atmosphere,
	inputsOf,
	lerpInputs,
} from "../src/parts/climate/atmosphere";
import { buildTile, far, near } from "../src/themes/train/terrain";
import { CARDS, SHADES, Tree, trees } from "../src/themes/train/trees";
import { modelOf, species } from "../src/parts/trees/species";

const noon = new Date(2026, 11, 18, 12, 0);
const choose = (choice: Partial<TrainChoice>) =>
	atmosphere(inputsOf(noon, { ...defaultTrainChoice, ...choice }));

test("a chosen time of day holds whatever the clock says", () => {
	const night = choose({ time: "night" });
	const midnight = choose({ time: "midnight" });
	const day = choose({ time: "day" });
	expect(night.night).toBe(1);
	expect(midnight.lit).toBeLessThan(night.lit);
	expect(day.night).toBe(0);
	expect(choose({ time: "sunset" }).elevation).toBeLessThan(
		choose({ time: "evening" }).elevation,
	);
	// The same choice at another hour gives the same sky.
	const late = atmosphere(
		inputsOf(new Date(2026, 11, 18, 23, 0), {
			...defaultTrainChoice,
			time: "day",
		}),
	);
	expect(late.skyTop).toEqual(day.skyTop);
});

test("seasons change what grows, and summer's sun stands higher", () => {
	const summer = choose({ season: "summer", time: "day" });
	const winter = choose({ season: "winter", time: "day" });
	const spring = choose({ season: "spring" });
	const autumn = choose({ season: "autumn" });
	expect(summer.elevation).toBeGreaterThan(winter.elevation + 30);
	expect(winter.bare).toBeGreaterThan(0.5);
	expect(summer.bare).toBe(0);
	expect(spring.blossom).toBeGreaterThan(0.5);
	expect(spring.water).toBeGreaterThan(0.5);
	expect(autumn.autumn).toBeGreaterThan(0.5);
	expect(winter.snowLine).toBeLessThan(summer.snowLine);
	expect(summer.tower).toBeGreaterThan(0);
	expect(winter.tower).toBe(0);
});

test("weather dims the light, shortens the view and wets or whitens the ground", () => {
	const clear = choose({ weather: "clear" });
	const rain = choose({ weather: "rain" });
	const fog = choose({ weather: "fog" });
	const snow = choose({ weather: "snow" });
	expect(rain.sunStrength).toBeLessThan(clear.sunStrength * 0.5);
	expect(rain.wet).toBe(1);
	expect(rain.rain).toBe(1);
	expect(fog.visibility).toBeLessThan(clear.visibility / 4);
	expect(snow.cover).toBe(1);
	expect(snow.snow).toBe(1);
	expect(clear.cloud).toBeLessThan(rain.cloud);
});

test("a change of choice passes through the moments between", () => {
	const day = inputsOf(noon, { ...defaultTrainChoice, time: "day" });
	const night = inputsOf(noon, { ...defaultTrainChoice, time: "night" });
	const half = lerpInputs(day, night, 0.5);
	expect(half.elevation).toBeCloseTo((day.elevation + night.elevation) / 2);
	// Winter to spring goes forward, not back through autumn and summer.
	const winter = inputsOf(noon, { ...defaultTrainChoice, season: "winter" });
	const spring = inputsOf(noon, { ...defaultTrainChoice, season: "spring" });
	const between = lerpInputs(winter, spring, 0.5).season;
	expect(between > 3.5 || between < 0.5).toBe(true);
	const rain = inputsOf(noon, { ...defaultTrainChoice, weather: "rain" });
	expect(lerpInputs(day, rain, 0.5).weather.wet).toBeCloseTo(0.5);
});

test("the same seed gives the same land, and tunnels go where it is hilly", () => {
	const a = createLand(createRoute(7));
	const b = createLand(createRoute(7));
	for (const x of [500, 9000, 31000])
		for (const z of [-30, -400, -2500])
			expect(a.height(x, z)).toBe(b.height(x, z));
	const route = createRoute(7);
	const tunnels = route.between(0, 200000).filter((e) => e.kind === "tunnel");
	expect(tunnels.length).toBeGreaterThan(5);
	const hills =
		tunnels.reduce((sum, e) => sum + reliefAt(7, e.start), 0) / tunnels.length;
	const everywhere =
		Array.from({ length: 400 }, (_, i) => reliefAt(7, i * 500)).reduce(
			(sum, r) => sum + r,
			0,
		) / 400;
	expect(hills).toBeGreaterThan(everywhere);
	// The landscape runs through the city, suburbs, mountains, fields and the sea, each as likely
	// as the others, and each looks like itself.
	const counts = new Map<string, number>();
	let all = 0;
	for (let seed = 1; seed <= 12; seed++)
		for (let x = 0; x < 100000; x += 250) {
			const kind = landscapeAt(seed, x).kind;
			counts.set(kind, (counts.get(kind) ?? 0) + 1);
			all++;
		}
	expect([...counts.keys()].sort()).toEqual([...landscapes].sort());
	for (const count of counts.values()) {
		expect(count / all).toBeGreaterThan(0.14);
		expect(count / all).toBeLessThan(0.26);
	}
	const middleOf = (kind: string) => {
		for (let x = 2000; ; x += 100)
			if (
				landscapeAt(7, x - 600).kind === kind &&
				landscapeAt(7, x + 600).kind === kind
			)
				return a.along(x);
	};
	expect(middleOf("sea").sea).toBeGreaterThan(0.9);
	expect(middleOf("mountains").relief).toBeGreaterThan(0.6);
	expect(middleOf("city").urban).toBeGreaterThan(0.6);
	expect(middleOf("suburb").urban).toBeGreaterThan(0.18);
	expect(middleOf("suburb").urban).toBeLessThan(0.6);
	expect(middleOf("fields").farm).toBeGreaterThan(0.6);
});

test("ground tiles meet without a step, near and far", () => {
	const land = createLand(createRoute(11));
	for (const ring of [near, far]) {
		const a = buildTile(land, ring, 4);
		const b = buildTile(land, ring, 5);
		for (let k = 0; k < ring.rows; k++) {
			const last = (k * ring.columns + ring.columns - 1) * 3;
			const first = k * ring.columns * 3;
			expect(a.position[last + 1]).toBeCloseTo(b.position[first + 1]!, 3);
		}
		expect(buildTile(land, ring, 4).position).toEqual(a.position);
	}
});

test("no tree or house stands in a paddy, and none in the water", () => {
	const route = createRoute(42);
	const land = landOf(route);
	let farmed = 0;
	let all = 0;
	let wet = 0;
	const strays: number[] = [];
	for (let x = 6000; x < 60000; x += 600) {
		for (const tree of trees(land, x, x + 600, 0, 1300)) {
			if (tree.y <= WATER) wet++;
			all++;
			const cover = land.cover(tree.x, tree.z, tree.y);
			if (cover.farm > 0.3 && cover.village < 0.1) {
				farmed++;
				// Only the cedars of a shrine's grove stand among the fields.
				if (tree.species !== Tree.cedar) strays.push(tree.species);
			}
		}
	}
	expect(wet).toBe(0);
	expect(strays).toEqual([]);
	// The groves are small: a few in a hundred of the trees.
	expect(farmed / all).toBeLessThan(0.08);
	let houses = 0;
	let inPaddies = 0;
	let flooded = 0;
	for (let index = 0; index < 600; index++) {
		const chunk = buildChunk(route, index);
		for (let i = 0; i < chunk.box.length; i += STRIDE) {
			if (chunk.box[i + 7] !== Kind.house) continue;
			const x = index * 80 + chunk.box[i]!;
			const z = chunk.box[i + 2]!;
			const h = land.height(x, z);
			if (h <= WATER) flooded++;
			houses++;
			const cover = land.cover(x, z, h);
			if (cover.farm > 0.45 && cover.village < 0.05) inPaddies++;
		}
	}
	expect(flooded).toBe(0);
	expect(houses).toBeGreaterThan(50);
	expect(inPaddies / houses).toBeLessThan(0.03);
}, 60_000);

const waterMaterials = {
	sea: new ShaderMaterial(),
	river: new ShaderMaterial(),
};

test("water is the sea's or a river's, or both where one runs into the other", () => {
	const coast = landOf(createRoute(2, "sea"));
	const fields = landOf(createRoute(2, "fields"));
	// A river crosses the line at 10561 m in both: into the sea, and through the fields.
	const index = Math.floor(10561 / near.length);
	const mouth = buildTile(coast, near, index).water!;
	const inland = buildTile(fields, near, index).water!;
	expect(inland.parts.sea.indices.length).toBe(0);
	expect(inland.parts.sea.near).toBe(Number.POSITIVE_INFINITY);
	expect(inland.parts.river.indices.length).toBeGreaterThan(0);
	expect(inland.parts.river.near).toBe(0);
	expect(inland.sea.every((x) => x === 0)).toBe(true);
	expect(mouth.parts.sea.indices.length).toBeGreaterThan(0);
	expect(mouth.parts.river.indices.length).toBeGreaterThan(0);
	// The one gives way to the other over some squares, drawn in both.
	expect(mouth.sea.some((x) => x > 0.2 && x < 0.8)).toBe(true);
	// The river's bed stops at the shore: out at sea the floor lies as deep before it as beside it.
	const out = -(coast.shore(10561) + 200);
	expect(coast.height(10561, out)).toBeCloseTo(coast.height(10961, out), 0);
	expect(coast.height(10561, out)).toBeLessThan(WATER - 4);
});

test("ground tiles are made as the train comes and freed once passed", () => {
	const scene = new Scene();
	const route = createRoute(3);
	const ground = createGround(scene, landOf(route), {}, {}, waterMaterials, {
		count: 9,
		heightOf: () => 10,
	});
	let most = 0;
	for (let distance = 0; distance < 60000; distance += 150) {
		ground.update(distance, 0.8, false);
		most = Math.max(most, ground.tiles, scene.children.length / 3);
	}
	ground.update(60000, 0.8, true);
	const settled = ground.tiles;
	expect(most).toBeLessThan(settled + 4);
	expect(settled).toBeLessThan(30);
	ground.dispose();
	expect(scene.children.length).toBe(0);
	expect(CARDS).toBeGreaterThan(0);
}, 60_000);

test("larch stands on the high ground alone, and every kind planted has its models", () => {
	const kinds = new Map<number, number>();
	for (const seed of [11, 42]) {
		const land = landOf(createRoute(seed, "mountains"));
		for (let x = 0; x < 12000; x += 1500)
			for (const tree of trees(land, x, x + 200, 0, 1300)) {
				kinds.set(tree.species, (kinds.get(tree.species) ?? 0) + 1);
				if (tree.species === Tree.larch) expect(tree.y).toBeGreaterThan(70);
				expect(species[modelOf(tree.species, tree.seed)]!.kind).toBe<unknown>(
					tree.species,
				);
			}
	}
	for (const kind of [Tree.larch, Tree.cedar, Tree.broad, Tree.maple])
		expect(kinds.get(kind) ?? 0).toBeGreaterThan(0);
});

test("past the whole trees a card shows the very tree whose shadow is cast", () => {
	const route = createRoute(42, "mountains");
	const land = landOf(route);
	let shades = 0;
	for (let index = 30; index < 60; index++) {
		const chunk = buildChunk(route, index);
		const from = index * 80;
		const cards = trees(land, from, from + 80, CARDS, SHADES);
		expect(chunk.shades.length).toBe(cards.length * 8);
		cards.forEach((card, i) => {
			const [x, , z, tall, turn, seed, kind, shade] = chunk.shades.slice(i * 8);
			expect(x! + from).toBeCloseTo(card.x, 1);
			expect(z).toBeCloseTo(card.z, 3);
			expect(-z!).toBeGreaterThanOrEqual(CARDS);
			expect([tall, turn, shade].map((n) => n!.toFixed(3))).toEqual(
				[card.tall, card.turn, card.shade].map((n) => n.toFixed(3)),
			);
			expect(modelOf(kind!, seed!)).toBe(modelOf(card.species, card.seed));
		});
		shades += cards.length;
	}
	expect(shades).toBeGreaterThan(100);
});

test("farmhouses stand among the fields, each with its windbreak", () => {
	const route = createRoute(42);
	const land = landOf(route);
	let fields = 0;
	let farms = 0;
	let windbreaks = 0;
	for (let index = 0; index < 600; index++) {
		const x = index * 80 + 40;
		if (land.cover(x, -200, land.height(x, -200)).farm < 0.4) continue;
		fields++;
		const chunk = buildChunk(route, index);
		for (let i = 0; i < chunk.box.length; i += STRIDE)
			if (chunk.box[i + 7] === Kind.house) farms++;
		for (let i = 0; i < chunk.trees.length; i += 8)
			if (chunk.trees[i + 6] === Tree.cedar) windbreaks++;
	}
	expect(fields).toBeGreaterThan(50);
	expect(farms / fields).toBeGreaterThan(1);
	expect(windbreaks).toBeGreaterThan(farms);
});

test("a chosen landscape stays that kind along the whole line, and ground.restart switches land", () => {
	for (const kind of landscapes) {
		const route = createRoute(19, kind);
		const land = landOf(route);
		for (let x = 0; x < 30000; x += 2000) {
			expect(landscapeAt(19, x, kind).kind).toBe(kind);
			const look = land.along(x);
			const nearStation = route
				.between(x - 420, x + 420)
				.some((e) => e.kind === "station");
			if (kind === "sea") expect(look.sea).toBeGreaterThan(0.9);
			if (kind === "mountains") expect(look.relief).toBeGreaterThan(0.6);
			if (kind === "city") expect(look.urban).toBeGreaterThan(0.6);
			if (kind === "suburb" && !nearStation) {
				expect(look.urban).toBeGreaterThan(0.18);
				expect(look.urban).toBeLessThan(0.6);
			}
			if (kind === "fields" && !nearStation)
				expect(look.farm).toBeGreaterThan(0.6);
		}
	}
	const scene = new Scene();
	const ground = createGround(
		scene,
		landOf(createRoute(3, "city")),
		{},
		{},
		waterMaterials,
		{ count: 9, heightOf: () => 10 },
	);
	ground.update(0, 0.8, true);
	expect(ground.tiles).toBeGreaterThan(0);
	ground.restart(landOf(createRoute(4, "sea")));
	expect(ground.tiles).toBe(0);
	ground.update(0, 0.8, true);
	expect(ground.tiles).toBeGreaterThan(0);
	ground.dispose();
});

test("riding progresses without hanging across every landscape including mountains", () => {
	for (const kind of ["auto", ...landscapes] as const) {
		const route = createRoute(19, kind);
		const ride = createRide(route);
		for (let i = 0; i < 3600; i++) ride.step(1 / 30);
		expect(ride.distance).toBeGreaterThan(1000);
		expect(Number.isFinite(ride.distance)).toBe(true);
	}
	// Mountain routes still allow rare stations rather than generating zero forever.
	const mountainEvents = createRoute(42, "mountains").between(0, 100_000);
	expect(mountainEvents.some((e) => e.kind === "tunnel")).toBe(true);
	expect(mountainEvents.some((e) => e.kind === "station")).toBe(true);
});

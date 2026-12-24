import { tone } from "../src/parts/colour";
import { expect, test } from "bun:test";
import {
	DEBRIS_COUNT,
	DEBRIS_FAR,
	DEBRIS_STRIDE,
	strew,
} from "../src/themes/space/debris";
import {
	CLOUD_COUNT,
	WORLD_COUNT,
	compositionKinds,
	createSystem,
	planOf,
	showpieceKinds,
	worldKinds,
	type ShowpieceForm,
	type ShowpieceKind,
	type StarSystem,
} from "../src/themes/space/systems";
import {
	STAR_DEPTH,
	coast,
	createVoyage,
	jump,
	type SpaceFrame,
} from "../src/themes/space/voyage";

const tick = 1 / 60;
/** The system's own world; undefined in a showpiece system. */
const mainOf = (system: StarSystem) =>
	system.worlds.find((world) => world.role === "main");
/** Steps the voyage until `done`, and returns the seconds that took. */
function until(
	voyage: ReturnType<typeof createVoyage>,
	done: (frame: SpaceFrame) => boolean,
	limit = 200,
) {
	let seconds = 0;
	while (!done(voyage.step(tick, false))) {
		seconds += tick;
		if (seconds > limit) throw new Error("The voyage never got there");
	}
	return seconds;
}

test("a star system is the same for the same voyage and number, and differs from the next", () => {
	expect(createSystem(4, 2)).toEqual(createSystem(4, 2));
	expect(createSystem(4, 2)).not.toEqual(createSystem(4, 3));
	expect(createSystem(4, 2)).not.toEqual(createSystem(5, 2));
});

test("every system but a showpiece has one to three worlds in calm colours, one of them its own", () => {
	const kinds = new Set<string>();
	let ringed = 0;
	for (let index = 0; index < 300; index++) {
		const system = createSystem(9, index);
		expect(system.index).toBe(index);
		if (system.showpiece) {
			expect(system.worlds).toEqual([]);
			continue;
		}
		expect(system.worlds.length).toBeGreaterThanOrEqual(1);
		expect(system.worlds.length).toBeLessThanOrEqual(WORLD_COUNT);
		expect(system.worlds.filter((world) => world.role === "main")).toHaveLength(
			1,
		);
		kinds.add(mainOf(system)!.kind);
		for (const world of system.worlds) {
			expect(worldKinds).toContain(world.kind);
			if (world.ring) {
				ringed++;
				expect(world.ring.inner).toBeGreaterThan(1.2);
				expect(world.ring.outer).toBeGreaterThan(world.ring.inner + 0.4);
			}
			// Pure colour mixed with grey: no channel is fully on or off.
			for (const colour of [
				...world.paint,
				...(world.air ? [world.air.colour] : []),
				...(world.ember ? [world.ember] : []),
				...(world.ring ? [world.ring.colour] : []),
			])
				for (const channel of colour) {
					expect(channel).toBeGreaterThanOrEqual(0.2);
					expect(channel).toBeLessThanOrEqual(0.8);
				}
		}
		for (const channel of system.sun.colour)
			expect(channel).toBeLessThanOrEqual(0.8);
	}
	expect([...kinds].sort()).toEqual([...worldKinds].sort());
	// Rings are neither rare nor everywhere.
	expect(ringed).toBeGreaterThan(40);
	expect(ringed).toBeLessThan(150);
});

test("the pictures come as often as they are meant to, and never the same one twice in a row", () => {
	const meant = {
		wide: {
			crescent: 16,
			"side-lit": 44,
			ringed: 13,
			pair: 13,
			far: 14,
		},
		tall: {
			crescent: 7,
			"side-lit": 46,
			ringed: 13,
			pair: 20,
			far: 14,
		},
	} as const;
	for (const [shape, besides] of [
		["wide", 60],
		["tall", 75],
	] as const) {
		const counts = new Map<string, number>();
		let ordinary = 0;
		let side = 0;
		for (const seed of [1, 2, 3, 4]) {
			let last = "";
			for (let index = 0; index < 1000; index++) {
				const plan = planOf(seed, index, shape === "wide");
				if (!plan) continue;
				ordinary++;
				expect(plan.composition === last).toBe(false);
				last = plan.composition;
				counts.set(last, (counts.get(last) ?? 0) + 1);
				if (plan.lighting === "side") side++;
				// Nothing near to light from the side, and a crescent is one because its star is behind it.
				if (last === "crescent" || last === "far")
					expect(plan.lighting).toBe("back");
				if (last === "side-lit") expect(plan.lighting).toBe("side");
			}
		}
		for (const kind of compositionKinds) {
			const share = (100 * counts.get(kind)!) / ordinary;
			expect(Math.abs(share - meant[shape][kind])).toBeLessThanOrEqual(3);
		}
		expect(Math.abs((100 * side) / ordinary - besides)).toBeLessThanOrEqual(3);
	}
});

test("each picture holds what it is made of, and the voyage opens on a world lit from the side", () => {
	for (const wide of [true, false])
		for (const seed of [9, 77]) {
			const first = createSystem(seed, 0, wide);
			expect(first).toMatchObject({
				composition: "side-lit",
				lighting: "side",
				swarm: false,
			});
			expect(["gas", "haze"]).not.toContain(mainOf(first)!.kind);
			for (let index = 0; index < 200; index++) {
				const system = createSystem(seed, index, wide);
				if (system.showpiece) continue;
				const { composition, lighting, worlds, sky, sun, swarm } = system;
				const main = mainOf(system)!;
				const moons = worlds.filter((world) => world.role === "moon").length;
				if (composition === "ringed") {
					expect(main.ring).not.toBeNull();
					expect(moons).toBeGreaterThanOrEqual(1);
				}
				if (composition === "pair") expect(moons).toBeGreaterThanOrEqual(1);
				if (composition === "far")
					expect(sky.clouds.length).toBeGreaterThanOrEqual(1);
				// A wonder and the star of a swarm are there to be seen.
				if (swarm || sun.kind !== "star") expect(lighting).toBe("back");
			}
		}
});

test("the same system is shown in a picture of its own in a wide area and in a tall one", () => {
	const voyage = createVoyage(9, true);
	expect(voyage.step(0, true).system).toEqual(createSystem(9, 0, true));
	voyage.fit(true);
	const wide = voyage.step(0, true).system;
	voyage.fit(false);
	const tall = voyage.step(0, true).system;
	expect(tall).toEqual(createSystem(9, 0, false));
	expect(tall.index).toBe(wide.index);
	// The star, who lives there and the kind of world stay as they were.
	for (let index = 0; index < 60; index++) {
		const one = createSystem(9, index, true);
		const other = createSystem(9, index, false);
		expect(other.sun).toEqual(one.sun);
		expect(other.showpiece).toEqual(one.showpiece);
		expect(mainOf(other)?.kind).toBe(mainOf(one)?.kind);
	}
});

test("the sky of a system is its own: the band of the galaxy, and up to three calm clouds of gas", () => {
	const seen = new Set<number>();
	for (let index = 0; index < 200; index++) {
		const { sky, showpiece } = createSystem(9, index);
		expect(sky).toEqual(createSystem(9, index).sky);
		expect(sky).not.toEqual(createSystem(9, index + 1).sky);
		expect(Math.hypot(...sky.band.pole)).toBeCloseTo(1);
		for (const value of [sky.band.glow, sky.band.width, sky.band.dust])
			expect(value).toBeGreaterThan(0);
		expect(sky.clouds.length).toBeLessThanOrEqual(CLOUD_COUNT);
		// A showpiece stands alone: no gas beside it.
		if (showpiece) expect(sky.clouds).toEqual([]);
		else seen.add(sky.clouds.length);
		for (const cloud of sky.clouds) {
			expect(Math.hypot(...cloud.towards)).toBeCloseTo(1);
			// It lies ahead, where the viewer looks.
			expect(cloud.towards[2]).toBeGreaterThan(0.8);
			expect(cloud.reach).toBeGreaterThan(0);
			expect(cloud.density).toBeGreaterThan(0);
			for (const channel of [...cloud.emission, ...cloud.reflection]) {
				expect(channel).toBeGreaterThanOrEqual(0.2);
				expect(channel).toBeLessThanOrEqual(0.8);
			}
		}
	}
	expect([...seen].sort()).toEqual([0, 1, 2, 3]);
});

test("no two worlds are alike: each has colours and a surface of its own", () => {
	const worlds = Array.from({ length: 200 }, (_, index) =>
		createSystem(9, index),
	).flatMap((system) => system.worlds);
	const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
	let twins = 0;
	for (let a = 0; a < worlds.length; a++)
		for (let b = a + 1; b < worlds.length; b++) {
			const [one, other] = [worlds[a]!, worlds[b]!];
			if (one.kind !== other.kind) continue;
			const colours = one.paint.every((colour, part) =>
				colour.every((channel, i) => near(channel, other.paint[part]![i]!)),
			);
			const surface =
				near(one.shape.scale, other.shape.scale) &&
				near(one.shape.warp, other.shape.warp) &&
				near(one.seed / 90, other.seed / 90);
			// Grey rock may come in the same greys twice; alike means the same colours on the same ground.
			if (colours && surface) twins++;
		}
	expect(twins).toBe(0);
	// The values that shape a surface stay where its painting expects them.
	for (const { shape, kind, clouds, relief, air, ember } of worlds) {
		for (const value of Object.values(shape)) {
			expect(Number.isFinite(value)).toBe(true);
			expect(value).toBeGreaterThanOrEqual(0);
		}
		expect(shape.rough).toBeLessThan(0.65);
		expect(shape.caps).toBeLessThanOrEqual(0.3);
		expect(clouds).toBeLessThanOrEqual(0.6);
		// Bare rock, Io and most icy moons have no air; seas, dust and every cloud world have.
		if (kind === "barren" || kind === "volcanic") expect(air).toBeNull();
		else if (kind !== "ice") expect(air).not.toBeNull();
		if (air) {
			expect(air.depth).toBeGreaterThan(0);
			expect(air.depth).toBeLessThan(1);
			expect(air.height).toBeLessThanOrEqual(0.05);
		}
		// Only a world of volcanoes glows, and cloud worlds have no ground to cast shade.
		expect(ember !== null).toBe(kind === "volcanic");
		if (kind === "gas" || kind === "haze" || kind === "volcanic")
			expect(relief).toBe(0);
		else expect(relief).toBeGreaterThan(0);
	}
});

test("of the icy worlds about one in four keeps thin air, as Pluto does; the rest have none", () => {
	const ice = Array.from({ length: 400 }, (_, index) => createSystem(5, index))
		.flatMap((system) => system.worlds)
		.filter((world) => world.kind === "ice");
	const hazy = ice.filter((world) => world.air).length / ice.length;
	expect(ice.length).toBeGreaterThan(80);
	expect(hazy).toBeGreaterThan(0.12);
	expect(hazy).toBeLessThan(0.4);
});

test("the system's own world is of every kind in turn and never the same kind twice in a row", () => {
	for (const seed of [1, 9, 4242]) {
		// A showpiece system has no worlds: its place in the turn is left empty.
		const kinds = Array.from({ length: 70 }, (_, index) => {
			return mainOf(createSystem(seed, index))?.kind ?? null;
		});
		for (let i = 1; i < kinds.length; i++)
			if (kinds[i]) expect(kinds[i]).not.toBe(kinds[i - 1]);
		for (let run = 0; run < 70; run += worldKinds.length) {
			const turn = kinds.slice(run, run + worldKinds.length);
			const shown = turn.filter((kind) => kind !== null);
			expect(new Set(shown).size).toBe(shown.length);
		}
	}
});

test("a tone is a calm colour of the hue asked for, whatever number the hue is", () => {
	const red = tone(0, 1, 0.5);
	expect(red[0]).toBeCloseTo(0.8);
	expect(red[1]).toBeCloseTo(0.2);
	expect(red[2]).toBeCloseTo(0.2);
	expect(tone(360, 1, 0.5)).toEqual(tone(0, 1, 0.5));
	expect(tone(-120, 1, 0.5)).toEqual(tone(240, 1, 0.5));
	const green = tone(120, 1, 0.5);
	expect(green[1]).toBeGreaterThan(green[0]);
	// Without strength it is grey, as light as asked.
	expect(tone(77, 0, 0.5)).toEqual([0.5, 0.5, 0.5]);
	for (const hue of [0, 59.9, 60, 180, 299, 359.99, 720.5])
		for (const channel of tone(hue, 1, 0.5)) {
			expect(channel).toBeGreaterThanOrEqual(0.2 - 1e-9);
			expect(channel).toBeLessThanOrEqual(0.8 + 1e-9);
		}
});

test("a voyage coasts, then jumps: the stars stretch, a tunnel hides the sky, and the next system rises from ahead", () => {
	const voyage = createVoyage(3);
	const start = voyage.step(0, false);
	expect(start).toMatchObject({
		warp: 0,
		tunnel: 0,
		arrival: 1,
		leaving: 0,
		streak: 0,
		jumps: 0,
		moving: true,
	});
	const first = start.system;
	// The first jump comes by itself, soon enough for a new viewer to see one.
	const waited = until(voyage, (frame) => frame.warp > 0);
	expect(waited).toBeGreaterThanOrEqual(coast.first[0] - 0.1);
	expect(waited).toBeLessThanOrEqual(coast.first[1] + 0.1);

	// The stars stretch more and more while the worlds slide past and fade.
	let warp = 0;
	let leaving = 0;
	const charged = until(voyage, (frame) => {
		if (frame.jumps === 0) {
			expect(frame.system).toBe(first);
			expect(frame.warp).toBeGreaterThanOrEqual(warp);
			expect(frame.leaving).toBeGreaterThanOrEqual(leaving);
			expect(frame.tunnel).toBe(0);
			warp = frame.warp;
			leaving = frame.leaving;
		}
		return frame.jumps === 1;
	});
	expect(charged).toBeCloseTo(jump.charge, 1);
	expect(warp).toBeGreaterThan(0.9);
	expect(leaving).toBeGreaterThan(0.95);

	// The next system takes its place unseen: nothing of it shows inside the tunnel.
	const inside = voyage.step(0, false);
	expect(inside.system).toEqual(createSystem(3, 1));
	expect(inside.system).not.toEqual(first);
	expect(inside.age).toBeLessThan(0.1);
	let deepest = 0;
	const through = until(voyage, (frame) => {
		if (frame.arrival === 0) {
			expect(frame.warp).toBe(1);
			deepest = Math.max(deepest, frame.tunnel);
		}
		return frame.arrival > 0;
	});
	// This jump's tunnel has a length of its own, between the shortest and four times that.
	expect(through).toBeCloseTo(inside.through, 1);
	expect(inside.through).toBeGreaterThanOrEqual(jump.tunnel);
	expect(inside.through).toBeLessThanOrEqual(jump.longest);
	expect(deepest).toBe(1);

	// Arriving, the stars shorten to points again and the worlds grow into their places.
	let arrival = 0;
	const arrived = until(voyage, (frame) => {
		expect(frame.tunnel).toBe(0);
		expect(frame.arrival).toBeGreaterThanOrEqual(arrival);
		arrival = frame.arrival;
		return frame.warp === 0;
	});
	expect(arrived).toBeCloseTo(jump.arrive, 1);
	const rest = voyage.step(tick, false);
	expect(rest).toMatchObject({ warp: 0, tunnel: 0, arrival: 1, leaving: 0 });
	expect(rest.jumps).toBe(1);

	// Then a long coast before the next jump.
	const coasted = until(voyage, (frame) => frame.warp > 0);
	expect(coasted).toBeGreaterThanOrEqual(coast.later[0] - 0.1);
	expect(coasted).toBeLessThanOrEqual(coast.later[1] + 0.1);
});

test("the stars drift slowly while coasting and rush by during a jump", () => {
	const voyage = createVoyage(3);
	const before = voyage.step(0, false).travel;
	const coasting = voyage.step(tick, false).travel - before;
	expect(coasting).toBeGreaterThan(0);
	expect(coasting).toBeLessThan(1);
	voyage.depart();
	until(voyage, (frame) => frame.tunnel === 1);
	const here = voyage.step(0, false).travel;
	const there = voyage.step(tick, false).travel;
	const rushed = (there - here + STAR_DEPTH) % STAR_DEPTH;
	expect(rushed).toBeGreaterThan(coasting * 100);
	expect(voyage.step(0, false).streak).toBeGreaterThan(100);
	// The stars come round again: the distance stays inside the box.
	for (let i = 0; i < 600; i++) {
		const { travel } = voyage.step(tick, false);
		expect(travel).toBeGreaterThanOrEqual(0);
		expect(travel).toBeLessThan(STAR_DEPTH);
	}
});

test("a jump can be asked for at once, but only while coasting", () => {
	const voyage = createVoyage(3);
	voyage.step(tick, false);
	voyage.depart();
	// The next step sets off, and the one after shows it.
	voyage.step(tick, false);
	expect(voyage.step(tick, false).warp).toBeGreaterThan(0);
	// Asking again during the jump does not start another when it is over.
	voyage.depart();
	until(voyage, (frame) => frame.jumps === 1 && frame.warp === 0);
	for (let i = 0; i < 300; i++) {
		const frame = voyage.step(tick, false);
		expect(frame.jumps).toBe(1);
		expect(frame.warp).toBe(0);
	}
});

test("with reduced motion nothing moves and no jump is made; one under way is not shown half done", () => {
	const voyage = createVoyage(3);
	const still = { ...voyage.step(0, true) };
	expect(still.moving).toBe(false);
	for (let i = 0; i < 100; i++) voyage.step(10, true);
	expect(voyage.step(0, true)).toEqual(still);

	voyage.depart();
	until(voyage, (frame) => frame.tunnel === 1);
	const settled = voyage.step(tick, true);
	expect(settled).toMatchObject({
		warp: 0,
		tunnel: 0,
		arrival: 1,
		leaving: 0,
		streak: 0,
		jumps: 1,
		moving: false,
	});
	// Motion comes back to a coast, not to the middle of that jump.
	expect(voyage.step(tick, false)).toMatchObject({ warp: 0, arrival: 1 });
});

test("a long gap or a broken clock does not leap through a jump", () => {
	const voyage = createVoyage(3);
	voyage.depart();
	voyage.step(tick, false);
	const frame = voyage.step(3600, false);
	expect(frame.jumps).toBe(0);
	expect(frame.warp).toBeLessThan(0.1);
	for (const seconds of [Number.NaN, Number.POSITIVE_INFINITY, -5]) {
		const clock = voyage.step(0, false).clock;
		expect(voyage.step(seconds, false).clock - clock).toBeLessThanOrEqual(0.25);
		expect(Number.isFinite(voyage.step(0, false).travel)).toBe(true);
	}
});

test("an ordinary star is a small disc of a calm colour, seldom the same size twice", () => {
	const sizes = new Set<string>();
	for (const seed of [9, 77])
		for (let index = 0; index < 300; index++) {
			const { sun, showpiece } = createSystem(seed, index);
			if (showpiece || sun.kind !== "star") continue;
			expect(sun.size).toBeGreaterThanOrEqual(0.03);
			expect(sun.size).toBeLessThanOrEqual(0.08);
			for (const channel of sun.colour) {
				expect(channel).toBeGreaterThanOrEqual(0.2);
				expect(channel).toBeLessThanOrEqual(0.8);
			}
			sizes.add(sun.size.toFixed(3));
		}
	expect(sizes.size).toBeGreaterThan(20);
});

test("now and then a wonder stands at a system's heart: a red or white dwarf, a neutron star, or a black hole", () => {
	const ranges = {
		"red-dwarf": [0.022, 0.038],
		"white-dwarf": [0.011, 0.019],
		"neutron-star": [0.006, 0.011],
	} as const;
	let total = 0;
	let special = 0;
	const seen = new Set<string>();
	for (const seed of [9, 77, 5]) {
		let previous = "star";
		for (let index = 0; index < 600; index++) {
			const { sun, worlds, showpiece } = createSystem(seed, index);
			total++;
			// The same wonder never stands in two systems in a row.
			if (sun.kind !== "star") expect(sun.kind).not.toBe(previous);
			previous = sun.kind;
			if (sun.kind === "star") continue;
			special++;
			seen.add(sun.kind);
			// A black hole is a showpiece of its own; its sun is only its light.
			if (sun.kind === "black-hole") {
				expect(showpiece?.kind).toBe("black-hole");
				expect(worlds).toEqual([]);
				continue;
			}
			expect(worlds.length).toBeGreaterThanOrEqual(1);
			const [from, to] = ranges[sun.kind as keyof typeof ranges];
			expect(sun.size).toBeGreaterThanOrEqual(from);
			expect(sun.size).toBeLessThanOrEqual(to);
			expect(Number.isFinite(sun.tilt)).toBe(true);
			expect(Number.isFinite(sun.spin)).toBe(true);
			expect(sun.halo).toBeGreaterThan(0);
			for (const channel of sun.colour)
				expect(channel).toBeLessThanOrEqual(0.8);
			if (sun.kind === "neutron-star") expect(sun.spin).not.toBe(0);
		}
	}
	// About one system in eight, and every wonder comes up.
	expect(special / total).toBeGreaterThan(0.06);
	expect(special / total).toBeLessThan(0.2);
	expect([...seen].sort()).toEqual([
		"black-hole",
		"neutron-star",
		"red-dwarf",
		"white-dwarf",
	]);
});

test("now and then a system is a showpiece of one of six kinds, and nothing else", () => {
	/** How far each is tilted: a galaxy shows its arms and a ring nebula its ring; the others are seen nearly from their edge. */
	const tilts: Record<ShowpieceKind, readonly [number, number]> = {
		"black-hole": [8, 30],
		galaxy: [25, 70],
		nebula: [12, 22],
		"ring-nebula": [52, 80],
		remnant: [12, 22],
		globular: [12, 22],
	};
	let total = 0;
	let showpieces = 0;
	const seen = new Map<ShowpieceKind, ShowpieceForm[]>();
	for (const seed of [9, 77, 5, 21, 340]) {
		expect(createSystem(seed, 0).showpiece).toBeNull();
		let previous = "";
		for (let index = 0; index < 600; index++) {
			const system = createSystem(seed, index);
			total++;
			const { showpiece, sun } = system;
			const kind = showpiece?.kind ?? "";
			// Besides the black holes none follows another.
			const rare = (kind: string) => kind !== "" && kind !== "black-hole";
			expect(rare(kind) && rare(previous)).toBe(false);
			previous = kind;
			if (!showpiece) {
				expect(sun.kind).not.toBe("black-hole");
				continue;
			}
			showpieces++;
			seen.set(showpiece.kind, [
				...(seen.get(showpiece.kind) ?? []),
				showpiece.form,
			]);
			expect(showpiece.kind === "black-hole").toBe(sun.kind === "black-hole");
			const [from, to] = tilts[showpiece.kind];
			const degrees = (showpiece.incline * 180) / Math.PI;
			expect(degrees).toBeGreaterThanOrEqual(from);
			expect(degrees).toBeLessThanOrEqual(to);
			expect(Math.abs(showpiece.turn)).toBeLessThanOrEqual(Math.PI);
			// Nothing else of the system: no worlds, no gas, nobody.
			expect(system.worlds).toEqual([]);
			expect(system.sky.clouds).toEqual([]);
			expect(system.life).toBe("none");
			expect(system.swarm).toBe(false);
			for (const channel of sun.colour) {
				expect(channel).toBeGreaterThanOrEqual(0.2);
				expect(channel).toBeLessThanOrEqual(0.8);
			}
		}
	}
	expect(showpieces / total).toBeGreaterThan(0.13);
	expect(showpieces / total).toBeLessThan(0.17);
	expect([...seen.keys()].sort()).toEqual([...showpieceKinds].sort());
	// Two of a kind are never the same one again.
	for (const forms of seen.values()) {
		expect(forms.length).toBeGreaterThan(10);
		expect(new Set(forms.map(({ shape }) => shape.join())).size).toBe(
			forms.length,
		);
	}
});

test("now and then debris comes from far ahead and sweeps by on one side, the same for the same voyage", () => {
	const pieces = new Float32Array(DEBRIS_COUNT * DEBRIS_STRIDE);
	const again = new Float32Array(DEBRIS_COUNT * DEBRIS_STRIDE);
	let empty = 0;
	let most = 0;
	const moments = 2400;
	for (let moment = 0; moment < moments; moment++) {
		const clock = moment * 0.25;
		const count = strew(5, clock, pieces);
		expect(strew(5, clock, again)).toBe(count);
		expect([...again.subarray(0, count * DEBRIS_STRIDE)]).toEqual([
			...pieces.subarray(0, count * DEBRIS_STRIDE),
		]);
		expect(count).toBeLessThanOrEqual(DEBRIS_COUNT);
		if (!count) empty++;
		most = Math.max(most, count);
		for (let piece = 0; piece < count; piece++) {
			const [x, y, ahead, size, , , red, green, blue, speed] = pieces.subarray(
				piece * DEBRIS_STRIDE,
			);
			// Beside the viewer's path, never along it: it cannot pass through the figure.
			expect(Math.abs(x!)).toBeGreaterThanOrEqual(1.8);
			expect(Math.abs(y!)).toBeLessThanOrEqual(2.4);
			expect(ahead).toBeGreaterThan(0);
			expect(ahead).toBeLessThanOrEqual(DEBRIS_FAR);
			expect(size).toBeGreaterThan(0.04);
			expect(size).toBeLessThanOrEqual(0.35);
			expect(speed).toBeGreaterThan(15);
			for (const channel of [red!, green!, blue!]) {
				expect(channel).toBeGreaterThanOrEqual(0.2);
				expect(channel).toBeLessThanOrEqual(0.8);
			}
		}
	}
	// It is there often enough to show the speed, and the sky is clear between.
	expect(empty).toBeGreaterThan(moments * 0.15);
	expect(empty).toBeLessThan(moments * 0.7);
	expect(most).toBeGreaterThan(1);
	// A piece comes nearer with time and is then gone.
	const start = Array.from({ length: 400 }, (_, i) => i * 0.1).find(
		(clock) => strew(5, clock, pieces) === 1,
	)!;
	strew(5, start, pieces);
	const first = pieces[2]!;
	expect(strew(5, start + 0.05, pieces)).toBeGreaterThanOrEqual(1);
	expect(pieces[2]).toBeLessThan(first);
	// Another voyage meets other debris.
	const other = Array.from({ length: 100 }, (_, i) => strew(6, i * 0.5, again));
	const same = Array.from({ length: 100 }, (_, i) => strew(5, i * 0.5, again));
	expect(other).not.toEqual(same);
});

test("the voyage carries the debris of its moment, and none while it stands still", () => {
	const voyage = createVoyage(5);
	let seen = 0;
	for (let i = 0; i < 400; i++) seen += voyage.step(0.05, false).pieces;
	expect(seen).toBeGreaterThan(0);
	expect(voyage.step(0.05, true).pieces).toBe(0);
});

test("no two jumps take the same time: the tunnel lasts from once to four times its shortest", () => {
	expect(jump.longest).toBeCloseTo(jump.tunnel * 4);
	const lengths: number[] = [];
	for (const seed of [1, 2, 3, 4, 5, 6]) {
		const voyage = createVoyage(seed);
		for (let jumps = 1; jumps <= 6; jumps++) {
			voyage.depart();
			until(voyage, (frame) => frame.jumps === jumps);
			const { through } = voyage.step(0, false);
			const seconds = until(voyage, (frame) => frame.arrival > 0);
			expect(seconds).toBeCloseTo(through, 1);
			lengths.push(through);
			until(voyage, (frame) => frame.warp === 0);
		}
	}
	for (const length of lengths) {
		expect(length).toBeGreaterThanOrEqual(jump.tunnel);
		expect(length).toBeLessThanOrEqual(jump.longest);
	}
	expect(
		new Set(lengths.map((length) => length.toFixed(2))).size,
	).toBeGreaterThan(lengths.length * 0.8);
	// Short ones and long ones both come up.
	expect(Math.min(...lengths)).toBeLessThan(jump.tunnel * 1.6);
	expect(Math.max(...lengths)).toBeGreaterThan(jump.tunnel * 3.2);
	// A caller that must know how long the tunnel lasts can say so, for that one jump.
	const voyage = createVoyage(9);
	voyage.depart(jump.tunnel);
	until(voyage, (frame) => frame.jumps === 1);
	expect(voyage.step(0, false).through).toBe(jump.tunnel);
	until(voyage, (frame) => frame.warp === 0 && frame.arrival === 1);
	voyage.depart();
	until(voyage, (frame) => frame.jumps === 2);
	expect(voyage.step(0, false).through).not.toBe(jump.tunnel);
});

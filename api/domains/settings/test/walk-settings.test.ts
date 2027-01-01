import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { createSettings } from "..";
import { migrateStoredSettings } from "../repository/migrate-stored";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("the walk's time, season, weather, pace and country default to auto, auto, fine, on foot and nature, persist apart from the train window's, and reject other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general).toMatchObject({
		walkTime: "auto",
		walkSeason: "auto",
		walkWeather: "fine",
		walkPace: "walk",
		walkLand: "nature",
	});
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.walkTime;
	delete older.general.walkSeason;
	delete older.general.walkWeather;
	delete older.general.walkPace;
	delete older.general.walkLand;
	expect(settingsSchema.parse(older).general).toMatchObject({
		walkTime: "auto",
		walkSeason: "auto",
		walkWeather: "fine",
		walkPace: "walk",
		walkLand: "nature",
	});
	for (const general of [
		{ walkTime: "noon" },
		{ walkSeason: "monsoon" },
		{ walkWeather: "storm" },
		{ walkPace: "car" },
		{ walkLand: "desert" },
		{ walkLand: "coast" },
	])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, ...general },
			}).success,
		).toBe(false);
	for (const walkLand of [
		"nature",
		"cyberpunk",
		"steampunk",
		"edo",
		"spacestation",
		"hangar",
		"garden",
		"tiny",
	] as const)
		expect(
			settingsSchema.parse({
				...original,
				general: { ...original.general, walkLand },
			}).general.walkLand,
		).toBe(walkLand);
	const settings = h.settings.get();
	settings.general.avatarTheme = "train";
	settings.general.walkTime = "sunset";
	settings.general.walkSeason = "autumn";
	settings.general.walkWeather = "auto";
	settings.general.walkPace = "bike";
	settings.general.walkLand = "cyberpunk";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const reopened = (
		await createSettings(h.store, { dbPath: h.dbPath, env: {} })
	).get().general;
	// Kept while another theme is chosen, and apart from the train window's own choice.
	expect(reopened).toMatchObject({
		avatarTheme: "train",
		walkTime: "sunset",
		walkSeason: "autumn",
		walkWeather: "auto",
		walkPace: "bike",
		walkLand: "cyberpunk",
		trainTime: "auto",
		trainSeason: "auto",
		trainWeather: "fine",
	});
});

const areas = {
	walkNatureArea: ["auto", "seaside", "valley", "highland", "mountain"],
	walkCyberpunkArea: [
		"auto",
		"neon",
		"avenue",
		"backstreet",
		"market",
		"quay",
		"arcade",
		"station",
	],
	walkEdoArea: ["auto", "omote", "wells"],
	walkSteampunkArea: ["auto", "galerie", "portes", "ruelle", "place", "quai"],
	walkSpacestationArea: [
		"auto",
		"lift",
		"view",
		"homes",
		"shops",
		"works",
		"engine",
		"farm",
		"water",
		"aquaria",
		"woods",
		"waterwall",
		"clinic",
	],
	walkHangarArea: ["auto", "gantry", "floor", "guns", "command", "scrap"],
	walkGardenArea: [
		"auto",
		"gate",
		"court",
		"pond",
		"pagoda",
		"bamboo",
		"cedars",
	],
	walkTinyArea: [
		"auto",
		"bedroom",
		"kids",
		"study",
		"living",
		"kitchen",
		"entry",
		"garden",
	],
} as const;
const keys = Object.keys(areas) as (keyof typeof areas)[];

test("each of the walk's places keeps an area of its own, all of them by default, and takes none of another's", async () => {
	const h = await setup();
	const original = h.settings.get();
	const read = (general: Record<string, unknown>) =>
		settingsSchema.safeParse({
			...original,
			general: { ...original.general, ...general },
		});
	const all = Object.fromEntries(keys.map((key) => [key, "auto"]));
	expect(original.general).toMatchObject(all);
	const older: { general: Record<string, unknown> } = structuredClone(original);
	for (const key of keys) delete older.general[key];
	expect(settingsSchema.parse(older).general).toMatchObject(all);
	for (const key of keys) {
		for (const area of areas[key])
			expect(read({ [key]: area }).data?.general[key]).toBe(area);
		for (const other of keys)
			if (other !== key)
				expect(read({ [key]: areas[other][1] }).success).toBe(false);
	}
	const settings = h.settings.get();
	settings.general.walkLand = "hangar";
	settings.general.walkHangarArea = "guns";
	settings.general.walkEdoArea = "wells";
	settings.general.walkNatureArea = "seaside";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.get().general).toMatchObject({
		...all,
		walkLand: "hangar",
		walkHangarArea: "guns",
		walkEdoArea: "wells",
		walkNatureArea: "seaside",
	});
});

test("each country the walk once had is read as nature; the towns and everything else stay as saved", async () => {
	const h = await setup();
	const original = h.settings.get();
	const read = (walkLand: string, areas = {}) => {
		const { document } = h.store.read((db) =>
			migrateStoredSettings(db, {
				...original,
				general: { ...original.general, walkPace: "bike", walkLand, ...areas },
			}),
		);
		return settingsSchema.parse(document).general;
	};
	for (const land of ["auto", "coast", "hills", "forest", "plain", "mountain"])
		expect(read(land)).toEqual({
			...original.general,
			walkPace: "bike",
			walkLand: "nature",
		});
	// The towns that were taken out again leave nothing of theirs behind, wherever one walks.
	const left = {
		walkEuropeArea: "pest-1890",
		walkMedinaArea: "samarkand",
		walkChinaArea: "kaifeng",
	};
	for (const land of ["europe", "medina", "china"])
		expect(read(land, left)).toEqual({
			...original.general,
			walkPace: "bike",
			walkLand: "nature",
		});
	expect(read("edo", { ...left, walkEdoArea: "wells" })).toEqual({
		...original.general,
		walkPace: "bike",
		walkLand: "edo",
		walkEdoArea: "wells",
	});
	for (const town of [
		"cyberpunk",
		"steampunk",
		"edo",
		"spacestation",
		"hangar",
		"garden",
		"tiny",
	] as const)
		expect(read(town).walkLand).toBe(town);
});

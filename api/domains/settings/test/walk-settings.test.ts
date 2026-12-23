import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { createSettings } from "..";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("the walk's time, season, weather, pace and country default to auto, auto, fine, on foot and any, persist apart from the train window's, and reject other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general).toMatchObject({
		walkTime: "auto",
		walkSeason: "auto",
		walkWeather: "fine",
		walkPace: "walk",
		walkLand: "auto",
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
		walkLand: "auto",
	});
	for (const general of [
		{ walkTime: "noon" },
		{ walkSeason: "monsoon" },
		{ walkWeather: "storm" },
		{ walkPace: "car" },
		{ walkLand: "desert" },
	])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, ...general },
			}).success,
		).toBe(false);
	for (const walkLand of ["cyberpunk", "steampunk", "spacestation"] as const)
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

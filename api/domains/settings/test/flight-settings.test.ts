import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { createSettings } from "..";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("the flight theme and its time and country default to auto, persist apart from the other scenes', and reject other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general).toMatchObject({
		flightTime: "auto",
		flightLand: "auto",
	});
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.flightTime;
	delete older.general.flightLand;
	expect(settingsSchema.parse(older).general).toMatchObject({
		flightTime: "auto",
		flightLand: "auto",
	});
	for (const general of [
		{ flightTime: "noon" },
		{ flightLand: "mountain" },
		{ flightWeather: "rain" },
	])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, ...general },
			}).success,
			JSON.stringify(general),
		).toBe(false);
	const island = h.settings.get();
	island.general.flightLand = "archipelago";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: island.revision,
		settings: island,
		keys: [],
	});
	expect(
		(await createSettings(h.store, { dbPath: h.dbPath, env: {} })).get().general
			.flightLand,
	).toBe("archipelago");
	const settings = h.settings.get();
	settings.general.avatarTheme = "flight";
	settings.general.flightTime = "sunset";
	settings.general.flightLand = "volcano";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const reopened = (
		await createSettings(h.store, { dbPath: h.dbPath, env: {} })
	).get().general;
	expect(reopened).toMatchObject({
		avatarTheme: "flight",
		flightTime: "sunset",
		flightLand: "volcano",
		walkTime: "auto",
		trainTime: "auto",
	});
});

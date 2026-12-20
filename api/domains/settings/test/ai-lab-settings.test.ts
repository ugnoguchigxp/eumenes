import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { createSettings } from "..";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("AI lab choices migrate, validate and persist independently of other scenery", async () => {
	const h = await setup();
	const settings = h.settings.get();
	const legacy: { general: Record<string, unknown> } =
		structuredClone(settings);
	delete legacy.general.aiLabTime;
	delete legacy.general.aiLabSeason;
	delete legacy.general.aiLabWeather;
	expect(settingsSchema.parse(legacy).general).toMatchObject({
		aiLabTime: "auto",
		aiLabSeason: "auto",
		aiLabWeather: "fine",
	});
	for (const key of ["aiLabTime", "aiLabSeason", "aiLabWeather"]) {
		expect(
			settingsSchema.safeParse({
				...settings,
				general: { ...settings.general, [key]: "unknown" },
			}).success,
		).toBe(false);
	}
	settings.general.avatarTheme = "ai-lab";
	settings.general.aiLabTime = "night";
	settings.general.aiLabSeason = "winter";
	settings.general.aiLabWeather = "snow";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const reopened = (
		await createSettings(h.store, { dbPath: h.dbPath, env: {} })
	).get();
	expect(reopened.general).toMatchObject({
		avatarTheme: "ai-lab",
		aiLabTime: "night",
		aiLabSeason: "winter",
		aiLabWeather: "snow",
		walkTime: "auto",
		walkWeather: "fine",
		trainSeason: "auto",
		trainWeather: "fine",
	});
});

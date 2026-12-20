import { afterEach, expect, test } from "bun:test";
import {
	mkdtempSync,
	readdirSync,
	rmSync,
	readFileSync,
	statSync,
	unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { openStore } from "../../../infrastructure/sqlite";
import {
	createSettings,
	migration,
	epochsMigration,
	readStoredLarm,
	readStoredWorldEnabled,
	registerSettings,
} from "..";
import { defaults } from "../service";
import { save } from "../repository";
import type { Settings } from "../contracts";
import { applySchema, cloudEndpoint, settingsSchema } from "../contracts";
import { cleanup, cloud, setup } from "./settings.fixture";
afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});
test("startup defaults and migrates backgrounds while preserving the saved document", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general.background).toBe("glb-maid");
	const cases = [
		[undefined, "glb-maid"],
		["light-fairy", "glb-maid"],
		["live2d-hiyori", "glb-maid"],
		["glb-midnight", "glb-batler"],
		["glb-batler", "glb-batler"],
		["glb-maid", "glb-maid"],
		["spatial", "spatial"],
	] as const;
	for (const [stored, background] of cases) {
		const settings = structuredClone(original);
		if (stored === undefined) delete settings.general.background;
		else settings.general.background = stored;
		settings.general.avatarBackgroundColor = "#123456";
		settings.general.avatarBackdropImageId = "saved_backdrop";
		settings.general.spatialScatter = 400;
		settings.general.avatarRibbons = "rich";
		await h.store.write((db) => save(db, settings));
		const reopened = await createSettings(h.store, {
			dbPath: h.dbPath,
			env: {},
		});
		const expected = {
			...settings,
			general: { ...settings.general, background },
		};
		expect(reopened.get()).toEqual(expected);
		const row = h.store.read(
			(db) =>
				db.query("SELECT document FROM settings_document WHERE id=1").get() as {
					document: string;
				},
		);
		expect(JSON.parse(row.document)).toEqual(expected);
	}
	expect(
		settingsSchema.safeParse({
			...original,
			general: { ...original.general, background: "unknown-background" },
		}).success,
	).toBe(false);
});

test.each([
	["light-fairy", "glb-maid"],
	["live2d-hiyori", "glb-maid"],
	["glb-midnight", "glb-batler"],
] as const)(
	"legacy %s saves and replays return %s and preserve newer settings",
	async (legacy, background) => {
		const h = await setup();
		const settings = h.settings.get();
		settings.general.background = legacy;
		const request = {
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		};
		const accepted = await h.settings.apply(request);
		expect(accepted.general.background).toBe(background);
		expect(h.settings.get()).toEqual(accepted);
		const legacyResult = {
			...accepted,
			general: { ...accepted.general, background: legacy },
		};
		await h.store.write((db) =>
			db
				.query("UPDATE settings_requests SET result=? WHERE id=?")
				.run(JSON.stringify(legacyResult), request.requestId),
		);
		const switched = await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: accepted.revision,
			settings: {
				...accepted,
				general: { ...accepted.general, background: "spatial" },
			},
			keys: [],
		});
		expect(await h.settings.apply(request)).toEqual(accepted);
		expect(h.settings.get()).toEqual(switched);
		await expect(
			h.settings.apply({ ...request, settings: accepted }),
		).rejects.toThrow("request_conflict");
		await expect(
			h.settings.apply({ ...request, requestId: crypto.randomUUID() }),
		).rejects.toThrow("revision_conflict");
	},
);
test("the avatar backdrop image id defaults to none, persists, clears and rejects other forms", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general.avatarBackdropImageId).toBeNull();
	const legacy: { general: Record<string, unknown> } =
		structuredClone(original);
	delete legacy.general.avatarBackdropImageId;
	expect(settingsSchema.parse(legacy).general.avatarBackdropImageId).toBeNull();
	for (const id of ["image_0123abcd", null]) {
		const settings = h.settings.get();
		settings.general.avatarBackdropImageId = id;
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		const reopened = await createSettings(h.store, {
			dbPath: h.dbPath,
			env: {},
		});
		expect(reopened.get().general.avatarBackdropImageId).toBe(id);
		expect(reopened.get().general.background).toBe(original.general.background);
	}
	for (const id of ["", "a/b", 'x")', "a".repeat(129), 1])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, avatarBackdropImageId: id },
			}).success,
		).toBe(false);
});
test("the avatar's theme defaults to the ribbons at subtle, persists apart from the colour and the image, and rejects other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general.avatarTheme).toBe("ribbons");
	expect(original.general.avatarRibbons).toBe("subtle");
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.avatarTheme;
	delete older.general.avatarRibbons;
	expect(settingsSchema.parse(older).general).toMatchObject({
		avatarTheme: "ribbons",
		avatarRibbons: "subtle",
	});
	const choices = [
		["none", "standard"],
		["space", "rich"],
		["train", "standard"],
		["snow-globe", "rich"],
		["submarine", "standard"],
		["walk", "rich"],
		["ribbons", "subtle"],
	] as const;
	for (const [theme, strength] of choices) {
		const settings = h.settings.get();
		settings.general.avatarTheme = theme;
		settings.general.avatarRibbons = strength;
		settings.general.avatarBackgroundColor = "#123456";
		settings.general.avatarBackdropImageId = "saved_backdrop";
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		const reopened = (
			await createSettings(h.store, { dbPath: h.dbPath, env: {} })
		).get().general;
		// The ribbons' strength is kept while another theme is chosen.
		expect(reopened.avatarTheme).toBe(theme);
		expect(reopened.avatarRibbons).toBe(strength);
		expect(reopened.avatarBackgroundColor).toBe("#123456");
		expect(reopened.avatarBackdropImageId).toBe("saved_backdrop");
	}
	for (const general of [
		{ avatarTheme: "" },
		{ avatarTheme: "stars" },
		{ avatarTheme: null },
		{ avatarRibbons: "off" },
		{ avatarRibbons: "strong" },
		{ avatarRibbons: 1 },
		{ avatarSpace: true },
	])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, ...general },
			}).success,
		).toBe(false);
});
test("the train window's time, season, weather and landscape default to auto, auto, fine and auto, persist, and reject other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general).toMatchObject({
		trainTime: "auto",
		trainSeason: "auto",
		trainWeather: "fine",
		trainLandscape: "auto",
	});
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.trainTime;
	delete older.general.trainSeason;
	delete older.general.trainWeather;
	delete older.general.trainLandscape;
	expect(settingsSchema.parse(older).general).toMatchObject({
		trainTime: "auto",
		trainSeason: "auto",
		trainWeather: "fine",
		trainLandscape: "auto",
	});
	const times = [
		"auto",
		"dawn",
		"morning",
		"day",
		"evening",
		"sunset",
		"dusk",
		"night",
		"midnight",
	] as const;
	const seasons = ["auto", "spring", "summer", "autumn", "winter"] as const;
	const weathers = [
		"auto",
		"clear",
		"fine",
		"cloudy",
		"drizzle",
		"rain",
		"fog",
		"snow",
	] as const;
	const landscapes = [
		"auto",
		"city",
		"suburb",
		"mountains",
		"fields",
		"sea",
	] as const;
	for (const trainTime of times)
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, trainTime },
			}).success,
		).toBe(true);
	for (const trainSeason of seasons)
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, trainSeason },
			}).success,
		).toBe(true);
	for (const trainWeather of weathers)
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, trainWeather },
			}).success,
		).toBe(true);
	for (const trainLandscape of landscapes)
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, trainLandscape },
			}).success,
		).toBe(true);
	const settings = h.settings.get();
	settings.general.avatarTheme = "none";
	settings.general.trainTime = "sunset";
	settings.general.trainSeason = "winter";
	settings.general.trainWeather = "snow";
	settings.general.trainLandscape = "sea";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const reopened = (
		await createSettings(h.store, { dbPath: h.dbPath, env: {} })
	).get().general;
	// The choice is kept while another theme is chosen.
	expect(reopened).toMatchObject({
		avatarTheme: "none",
		trainTime: "sunset",
		trainSeason: "winter",
		trainWeather: "snow",
		trainLandscape: "sea",
	});
	for (const general of [
		{ trainTime: "" },
		{ trainTime: "noon" },
		{ trainTime: null },
		{ trainSeason: "rainy" },
		{ trainSeason: 1 },
		{ trainWeather: "storm" },
		{ trainWeather: null },
		{ trainLandscape: "desert" },
		{ trainLandscape: null },
	])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, ...general },
			}).success,
		).toBe(false);
});
test("the submarine window's time, sight and water default to auto, auto and normal, persist, and reject other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general).toMatchObject({
		submarineTime: "auto",
		submarineSight: "auto",
		submarineWater: "normal",
	});
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.submarineTime;
	delete older.general.submarineSight;
	delete older.general.submarineWater;
	expect(settingsSchema.parse(older).general).toMatchObject({
		submarineTime: "auto",
		submarineSight: "auto",
		submarineWater: "normal",
	});
	for (const general of [
		{ submarineTime: "noon" },
		{ submarineSight: "atlantis" },
		{ submarineWater: "muddy" },
	])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, ...general },
			}).success,
		).toBe(false);
	const settings = h.settings.get();
	settings.general.avatarTheme = "none";
	settings.general.submarineTime = "night";
	settings.general.submarineSight = "warship";
	settings.general.submarineWater = "murky";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const reopened = (
		await createSettings(h.store, { dbPath: h.dbPath, env: {} })
	).get().general;
	// The choice is kept while another theme is chosen.
	expect(reopened).toMatchObject({
		avatarTheme: "none",
		submarineTime: "night",
		submarineSight: "warship",
		submarineWater: "murky",
	});
});
test("stored ribbons that were off and the stored space switch become the one theme", async () => {
	const h = await setup();
	const original = h.settings.get();
	const cases = [
		[{ avatarRibbons: "off" }, "none", "subtle"],
		[{ avatarRibbons: "rich", avatarSpace: true }, "space", "rich"],
		[{ avatarRibbons: "standard", avatarSpace: false }, "ribbons", "standard"],
		[{ avatarRibbons: "off", avatarSpace: true }, "space", "subtle"],
	] as const;
	for (const [stored, theme, strength] of cases) {
		const { avatarTheme: _theme, ...general } = original.general;
		const document = { ...original, general: { ...general, ...stored } };
		await h.store.write((db) => save(db, document as never));
		const reopened = await createSettings(h.store, {
			dbPath: h.dbPath,
			env: {},
		});
		const expected = {
			...original,
			general: {
				...original.general,
				avatarTheme: theme,
				avatarRibbons: strength,
			},
		};
		expect(reopened.get()).toEqual(expected);
		const row = h.store.read(
			(db) =>
				db.query("SELECT document FROM settings_document WHERE id=1").get() as {
					document: string;
				},
		);
		expect(JSON.parse(row.document)).toEqual(expected);
	}
});
test("a stored retired theme, the retro shooter, opens as the default theme and keeps the rest", async () => {
	const h = await setup();
	const original = h.settings.get();
	const document = {
		...original,
		general: {
			...original.general,
			avatarTheme: "retro-fps",
			avatarRibbons: "rich",
			avatarBackgroundColor: "#123456",
		},
	};
	await h.store.write((db) => save(db, document as never));
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.get().general).toEqual({
		...original.general,
		avatarTheme: "ribbons",
		avatarRibbons: "rich",
		avatarBackgroundColor: "#123456",
	});
});
test("a fresh install has no profile; the env import and saved choices survive reopening", async () => {
	expect(defaults({}).larm.profile).toBeUndefined();
	expect(defaults({ LARM_PROFILE: " " }).larm.profile).toBeUndefined();
	expect(defaults({ LARM_PROFILE: "env-profile" }).larm.profile).toBe(
		"env-profile",
	);
	const h = await setup();
	expect(h.settings.get().larm.profile).toBeUndefined();
	const missing = structuredClone(h.settings.get()) as {
		larm: { profile?: string };
	};
	delete missing.larm.profile;
	expect(settingsSchema.parse(missing).larm.profile).toBeUndefined();
	for (const profile of ["test-profile", "test-profile-large"]) {
		const s = h.settings.get();
		s.larm.profile = profile;
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: s.revision,
			settings: s,
			keys: [],
		});
		const reopened = await createSettings(h.store, {
			dbPath: h.dbPath,
			env: { LARM_PROFILE: "different-env-profile" },
		});
		expect(reopened.get().larm.profile).toBe(profile);
	}
});
test("same-host can start unconfigured while configured URLs still require loopback", () => {
	const settings = defaults({ LARM_AUDIENCE: "same-host" });
	expect(settings.larm.baseUrl).toBeNull();
	for (const baseUrl of ["http://192.168.1.10", "http://device.local"])
		expect(
			settingsSchema.safeParse({
				...settings,
				larm: { ...settings.larm, baseUrl },
			}).success,
		).toBe(false);
	expect(
		settingsSchema.safeParse({
			...settings,
			larm: { ...settings.larm, baseUrl: "http://127.0.0.1:9810" },
		}).success,
	).toBe(true);
});
test("backend live evaluation reads the saved LARM connection without changing settings", async () => {
	const h = await setup();
	const saved = h.settings.get();
	expect(saved.larm.baseUrl).toBeNull();
	saved.larm.baseUrl = "http://127.0.0.1:9810";
	saved.larm.profile = "saved-profile";
	saved.larm.audience = "same-host";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: saved.revision,
		settings: saved,
		keys: [],
	});
	const before = h.settings.get();
	expect(readStoredLarm(h.dbPath)).toEqual(before.larm);
	expect(h.settings.get()).toEqual(before);
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.get().larm).toEqual(before.larm);
});
test("new voice settings wait for a conversational pause and retain a saved custom interval", async () => {
	const h = await setup();
	const s = h.settings.get();
	expect(s.voice.silenceMs).toBe(1500);
	s.voice.silenceMs = 700;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.get().voice.silenceMs).toBe(700);
});
test("old settings retain normal playback; speech adjustments validate and persist", async () => {
	const h = await setup();
	const old = JSON.parse(JSON.stringify(h.settings.get()));
	delete old.voice.outputVolume;
	delete old.larm.speed;
	expect(settingsSchema.parse(old).voice.outputVolume).toBe(1);
	const s = settingsSchema.parse(old);
	s.voice.outputVolume = 0;
	s.larm.voice = "selected-voice";
	s.larm.speed = 1.4;
	s.larm.style = "sweet";
	s.larm.pitchScale = 0.03;
	s.larm.intonationScale = 1.15;
	s.larm.autoIntonation = true;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.get().larm).toMatchObject({
		voice: "selected-voice",
		speed: 1.4,
		style: "sweet",
		pitchScale: 0.03,
		intonationScale: 1.15,
		autoIntonation: true,
	});
	expect(reopened.get().voice.outputVolume).toBe(0);
	for (const speed of [0, 2.1, NaN])
		expect(
			settingsSchema.safeParse({ ...s, larm: { ...s.larm, speed } }).success,
		).toBe(false);
	for (const outputVolume of [-0.1, 1.1, NaN])
		expect(
			settingsSchema.safeParse({ ...s, voice: { ...s.voice, outputVolume } })
				.success,
		).toBe(false);
});
test("world.enabled defaults to false (also for saved documents without it), persists through apply and is what startup reads", async () => {
	const h = await setup();
	expect(h.settings.get().world).toEqual({
		enabled: false,
		curationResourceId: null,
	});
	expect(readStoredWorldEnabled(h.store)).toBe(false);
	// A document saved before this setting existed still loads, with World off.
	const legacy = JSON.parse(JSON.stringify(h.settings.get()));
	delete legacy.world;
	await h.store.write((db) => {
		db.query("UPDATE settings_document SET document=? WHERE id=1").run(
			JSON.stringify(legacy),
		);
	});
	expect(readStoredWorldEnabled(h.store)).toBe(false);
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	const s = reopened.get();
	s.world.enabled = true;
	await reopened.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});
	expect(readStoredWorldEnabled(h.store)).toBe(true);
	const again = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(again.get().world.enabled).toBe(true);
	expect(
		settingsSchema.safeParse({ ...s, world: { enabled: "yes" } }).success,
	).toBe(false);
	expect(
		settingsSchema.safeParse({ ...s, world: { enabled: true, extra: 1 } })
			.success,
	).toBe(false);
});
test("the settings API saves world.enabled and returns it", async () => {
	const h = await setup();
	const app = new Hono();
	registerSettings(app, h.settings);
	const s = h.settings.get();
	s.world.enabled = true;
	const response = await app.request("/api/settings/apply", {
		method: "POST",
		body: JSON.stringify({
			requestId: crypto.randomUUID(),
			expectedRevision: s.revision,
			settings: s,
			keys: [],
		}),
	});
	expect(response.status).toBe(200);
	expect(((await response.json()) as Settings).world.enabled).toBe(true);
	const saved = (await (await app.request("/api/settings")).json()) as Settings;
	expect(saved.world).toEqual({ enabled: true, curationResourceId: null });
	expect(readStoredWorldEnabled(h.store)).toBe(true);
});
test("readStoredWorldEnabled is false while no settings document exists", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-settings-world-"));
	const store = openStore(join(dir, "test.db"), [migration, epochsMigration]);
	cleanup.push(async () => {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	expect(readStoredWorldEnabled(store)).toBe(false);
});
test("bootstraps once; atomic revision and idempotency; encrypted secret never in document", async () => {
	const h = await setup();
	const s = h.settings.get();
	expect(s.routes.llm.cloudAllowed).toBe(true);
	const c = cloud(s);
	const input = {
		requestId: crypto.randomUUID(),
		expectedRevision: 0,
		settings: s,
		keys: [{ connectionId: c, value: "fixture-cloud-secret" }],
	};
	const saved = await h.settings.apply(input);
	expect(saved.revision).toBe(1);
	expect(await h.settings.apply(input)).toEqual(saved);
	expect(h.settings.credential(saved.connections[0]!)).toBe(
		"fixture-cloud-secret",
	);
	expect(JSON.stringify(h.settings.get())).not.toContain(
		"fixture-cloud-secret",
	);
	const rows = h.store.read((db) =>
		db.query("SELECT * FROM settings_credentials").all(),
	);
	expect(JSON.stringify(rows)).not.toContain("fixture-cloud-secret");
	expect(readFileSync(join(h.dir, "keys/settings.key")).length).toBe(32);
	expect(statSync(join(h.dir, "keys/settings.key")).mode & 0o777).toBe(0o600);
	// Created atomically: no temp file is left beside the key.
	expect(readdirSync(join(h.dir, "keys"))).toEqual(["settings.key"]);
	await expect(
		h.settings.apply({
			...input,
			settings: { ...s, general: { ...s.general, theme: "dark" } },
		}),
	).rejects.toThrow("request_conflict");
	await expect(
		h.settings.apply({ ...input, requestId: crypto.randomUUID() }),
	).rejects.toThrow("revision_conflict");
	expect(h.settings.get()).toEqual(saved);
});
test("revocation epochs cannot be reset by client; origin changes cannot reuse credential", async () => {
	const h = await setup();
	const s = h.settings.get();
	const c = cloud(s);
	let saved = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: 0,
		settings: s,
		keys: [{ connectionId: c, value: "fixture-key" }],
	});
	const changed = structuredClone(saved);
	changed.connections[0]!.baseUrl = "https://other.test/v1";
	await expect(
		h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: 1,
			settings: changed,
			keys: [],
		}),
	).rejects.toThrow("invalid_origin_requires_new_key");
	const old = structuredClone(saved);
	saved.routes.llm.cloudAllowed = false;
	saved = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: 1,
		settings: saved,
		keys: [],
	});
	saved.routes.llm.cloudAllowed = true;
	saved.routes.llm.epoch = 0;
	saved = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: 2,
		settings: saved,
		keys: [],
	});
	expect(saved.routes.llm.epoch).toBe(1);
	expect(
		h.store.read((db) => h.settings.valid(db, old, "llm", old.connections[0])),
	).toBe(false);
});
test("missing or wrong master key preserves data, disables ciphertext and does not regenerate", async () => {
	const h = await setup();
	const s = h.settings.get();
	const c = cloud(s);
	const saved = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: 0,
		settings: s,
		keys: [{ connectionId: c, value: "fixture-key" }],
	});
	unlinkSync(join(h.dir, "keys/settings.key"));
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.diagnostics().keyError).toBe("secret_key_unavailable");
	expect(reopened.credential(saved.connections[0]!)).toBeNull();
	expect(reopened.get()).toEqual(saved);
	const wrong = await createSettings(h.store, {
		dbPath: h.dbPath,
		env: { EUMENES_SECRET_KEY: Buffer.alloc(32).toString("base64") },
	});
	expect(wrong.diagnostics().keyError).toBe("secret_key_unavailable");
});

test("deleting then recreating the same connection ID cannot revive old permissions", async () => {
	const h = await setup();
	const s = h.settings.get();
	const c = cloud(s);
	const saved = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: 0,
		settings: s,
		keys: [{ connectionId: c, value: "fixture-key" }],
	});
	const deleted = structuredClone(saved);
	deleted.connections = [];
	deleted.resources = [];
	deleted.routes.llm.fallbackId = null;
	const removed = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: saved.revision,
		settings: deleted,
		keys: [],
	});
	const recreated = structuredClone(saved);
	recreated.revision = removed.revision;
	const restored = await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: removed.revision,
		settings: recreated,
		keys: [],
	});
	expect(restored.connections[0]!.epoch).toBeGreaterThan(
		saved.connections[0]!.epoch,
	);
	expect(
		h.store.read((db) =>
			h.settings.valid(db, saved, "llm", saved.connections[0]),
		),
	).toBe(false);
});

test("malformed LARM URLs are validation errors and same-host requires loopback", async () => {
	const h = await setup();
	const s = h.settings.get();
	for (const baseUrl of ["bad-url", "", "https://public.example"])
		await expect(
			h.settings.apply({
				requestId: crypto.randomUUID(),
				expectedRevision: 0,
				settings: { ...s, larm: { ...s.larm, baseUrl } },
				keys: [],
			}),
		).rejects.toThrow();
	// safeParse must return an issue instead of throwing from URL construction.
	const { settingsSchema } = await import("../contracts");
	expect(
		settingsSchema.safeParse({ ...s, larm: { ...s.larm, baseUrl: "bad-url" } })
			.success,
	).toBe(false);
	expect(
		settingsSchema.safeParse({
			...s,
			larm: { ...s.larm, audience: "same-host", baseUrl: null },
		}).success,
	).toBe(true);
});

test("key replacement, key deletion and connection deletion discard obsolete ciphertext", async () => {
	const h = await setup();
	const s = h.settings.get();
	const c = cloud(s);
	const apply = (
		settings: Settings,
		keys: Array<{ connectionId: string; value: string | null }>,
	) =>
		h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys,
		});
	const count = () =>
		h.store.read(
			(db) =>
				(
					db.query("SELECT count(*) AS n FROM settings_credentials").get() as {
						n: number;
					}
				).n,
		);
	let saved = await apply(s, [{ connectionId: c, value: "first-key" }]);
	saved = await apply(saved, [{ connectionId: c, value: "replacement-key" }]);
	expect(count()).toBe(1);
	expect(h.settings.credential(saved.connections[0]!)).toBe("replacement-key");
	saved = await apply(saved, [{ connectionId: c, value: null }]);
	expect(count()).toBe(0);
	saved = await apply(saved, [{ connectionId: c, value: "last-key" }]);
	saved.connections = [];
	saved.resources = [];
	saved.routes.llm.fallbackId = null;
	await apply(saved, []);
	expect(count()).toBe(0);
	unlinkSync(join(h.dir, "keys/settings.key"));
	const reopened = await createSettings(h.store, { dbPath: h.dbPath, env: {} });
	expect(reopened.diagnostics().keyError).toBeNull();
});

test("envRef must be allowlisted when saved and when resolved", async () => {
	const { isAllowedEnvRef } = await import("../service");
	const openai = "https://api.openai.com/v1";
	expect(isAllowedEnvRef("EUMENES_CLOUD_KEY", [], "https://evil.example")).toBe(
		true,
	);
	expect(isAllowedEnvRef("OPENAI_API_KEY", [], openai)).toBe(true);
	expect(isAllowedEnvRef("OPENAI_API_KEY", [], "https://evil.example")).toBe(
		false,
	);
	expect(isAllowedEnvRef("OPENAI_API_KEY", [], "not a url")).toBe(false);
	expect(isAllowedEnvRef("MY_KEY", ["MY_KEY"], "https://evil.example")).toBe(
		true,
	);
	expect(isAllowedEnvRef("PATH", [], openai)).toBe(false);
	expect(isAllowedEnvRef("AWS_SECRET_ACCESS_KEY", [], openai)).toBe(false);
	expect(isAllowedEnvRef("toString", [], openai)).toBe(false);

	const dir = mkdtempSync(join(tmpdir(), "eumenes-settings-"));
	const dbPath = join(dir, "test.db");
	const store = openStore(dbPath, [migration, epochsMigration]);
	const settings = await createSettings(store, {
		dbPath,
		env: { AWS_SECRET_ACCESS_KEY: "x", OPENAI_API_KEY: "sk-test" },
	});
	cleanup.push(async () => {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const s = settings.get();
	const c = cloud(s);
	s.connections[0]!.envRef = "AWS_SECRET_ACCESS_KEY";
	await expect(
		settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: 0,
			settings: s,
			keys: [],
		}),
	).rejects.toThrow("invalid_env_ref");
	s.connections[0]!.envRef = "OPENAI_API_KEY";
	// A provider key cannot be pointed at a host that is not the provider's.
	await expect(
		settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: 0,
			settings: s,
			keys: [],
		}),
	).rejects.toThrow("invalid_env_ref");
	s.connections[0]!.baseUrl = "https://api.openai.com/v1";
	const saved = await settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: 0,
		settings: s,
		keys: [],
	});
	expect(settings.credential(saved.connections[0]!)).toBe("sk-test");
	expect(String(saved.connections[0]!.id)).toBe(String(c));
	expect(() =>
		settings.credential({ ...saved.connections[0]!, envRef: "PATH" }),
	).toThrow("env_ref_not_allowed");
	// A saved connection whose host no longer matches fails on use.
	expect(() =>
		settings.credential({
			...saved.connections[0]!,
			baseUrl: "https://evil.example/v1",
		}),
	).toThrow("env_ref_not_allowed");
});

test("cloud connections require https outside private networks", () => {
	const ok = (baseUrl: string) => cloudEndpoint.safeParse(baseUrl).success;
	expect(ok("http://192.168.0.5")).toBe(true);
	expect(ok("http://localhost:8080")).toBe(true);
	expect(ok("http://foo.local")).toBe(true);
	expect(ok("http://172.20.1.1")).toBe(true);
	expect(ok("https://example.com")).toBe(true);
	expect(ok("http://example.com")).toBe(false);
	expect(ok("http://172.32.0.1")).toBe(false);
	expect(ok("http://169.254.169.254")).toBe(false);
});

test("a saved http cloud URL still loads, but applying it is rejected", async () => {
	const h = await setup();
	const s = h.settings.get();
	cloud(s);
	s.connections[0]!.baseUrl = "http://api.example.com/v1";
	expect(settingsSchema.safeParse(s).success).toBe(true);
	expect(
		applySchema.safeParse({
			requestId: crypto.randomUUID(),
			expectedRevision: 0,
			settings: s,
			keys: [],
		}).success,
	).toBe(false);
});

test("stored settings containing the retired router section load cleanly and strip it", async () => {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-settings-router-retire-"));
	const dbPath = join(dir, "test.db");
	const store = openStore(dbPath, [migration, epochsMigration]);
	cleanup.push(async () => {
		await store.close();
		rmSync(dir, { recursive: true, force: true });
	});
	const initial = await createSettings(store, { dbPath });
	const legacy = {
		...initial.get(),
		router: {
			structureResourceId: "00000000-0000-4000-8000-000000000001",
			structureTimeoutMs: 5000,
			feedbackNear: 0.9,
			feedbackWeight: 2,
		},
	};
	await store.write((db) => {
		db.query("UPDATE settings_document SET document=? WHERE id=1").run(
			JSON.stringify(legacy),
		);
	});
	const reopened = await createSettings(store, { dbPath });
	expect("router" in reopened.get()).toBe(false);
	const stored = store.read(
		(db) =>
			JSON.parse(
				(
					db
						.query("SELECT document FROM settings_document WHERE id=1")
						.get() as { document: string }
				).document,
			) as Record<string, unknown>,
	);
	expect("router" in stored).toBe(false);
});

test("an older client dropping the initiative field closes every optional stage without restoring unmetered work", async () => {
	const h = await setup();
	const value = h.settings.get();
	expect(value.agency.initiative).toBeUndefined();
	const apply = (settings: Settings) =>
		h.settings.apply({
			settings,
			expectedRevision: settings.revision,
			requestId: crypto.randomUUID(),
			keys: [],
		});
	value.agency.initiative = {
		automaticReports: true,
		goalInitiative: true,
		memoryChanges: true,
		curiosity: "share",
		experience: true,
		timeZone: "Asia/Tokyo",
		dailyCostLimit: 0,
		runCostLimit: 0,
	};
	const next = await apply(value);
	delete next.agency.initiative;
	await apply(next);
	expect(h.settings.get().agency.initiative).toEqual({
		automaticReports: false,
		goalInitiative: false,
		memoryChanges: false,
		curiosity: "off",
		experience: false,
		dailyCostLimit: 0,
		runCostLimit: 0,
	});
});

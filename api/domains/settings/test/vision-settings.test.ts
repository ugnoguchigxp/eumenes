import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { createSettings } from "..";
import { avatarShaders, avatarVisions } from "../contracts/avatar-themes";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("the vision defaults to none, persists apart from the theme, and rejects other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general.avatarVision).toBe("none");
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.avatarVision;
	expect(settingsSchema.parse(older).general.avatarVision).toBe("none");
	// What only a model can be made of is not for what is behind it.
	for (const avatarVision of ["plush", "clay", "standard", "", null])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, avatarVision },
			}).success,
			String(avatarVision),
		).toBe(false);
	for (const avatarVision of avatarVisions.toReversed()) {
		const settings = h.settings.get();
		settings.general.avatarVision = avatarVision;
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
			avatarVision,
			avatarTheme: original.general.avatarTheme,
		});
	}
});

test("the avatar's own shader defaults to standard, persists apart from the backdrop's, and rejects other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general.avatarShader).toBe("standard");
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.avatarShader;
	expect(settingsSchema.parse(older).general.avatarShader).toBe("standard");
	for (const avatarShader of ["blur", "none", "", null])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, avatarShader },
			}).success,
			String(avatarShader),
		).toBe(false);
	for (const avatarShader of avatarShaders.toReversed()) {
		const settings = h.settings.get();
		settings.general.avatarShader = avatarShader;
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		const reopened = (
			await createSettings(h.store, { dbPath: h.dbPath, env: {} })
		).get().general;
		expect(reopened).toMatchObject({ avatarShader, avatarVision: "none" });
	}
});

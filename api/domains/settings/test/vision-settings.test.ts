import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { createSettings } from "..";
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
	for (const avatarVision of ["svg", "", null])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, avatarVision },
			}).success,
			String(avatarVision),
		).toBe(false);
	for (const avatarVision of [
		"wireframe",
		"code",
		"flame",
		"pixel",
		"voxel",
		"manga",
	] as const) {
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

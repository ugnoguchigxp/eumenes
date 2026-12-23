import { afterEach, expect, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { avatarOutfits } from "../contracts/avatar-themes";
import { createSettings } from "..";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("the maid wears her uniform unless told otherwise, keeps what is chosen, and rejects other values", async () => {
	const h = await setup();
	const original = h.settings.get();
	expect(original.general.avatarOutfit).toBe("maid");
	const older: { general: Record<string, unknown> } = structuredClone(original);
	delete older.general.avatarOutfit;
	expect(settingsSchema.parse(older).general.avatarOutfit).toBe("maid");
	for (const avatarOutfit of ["coat", "", null])
		expect(
			settingsSchema.safeParse({
				...original,
				general: { ...original.general, avatarOutfit },
			}).success,
			String(avatarOutfit),
		).toBe(false);
	for (const avatarOutfit of [...avatarOutfits].reverse()) {
		const settings = h.settings.get();
		settings.general.avatarOutfit = avatarOutfit;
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
			avatarOutfit,
			avatarTheme: original.general.avatarTheme,
		});
	}
});

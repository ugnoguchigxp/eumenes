import { afterEach, expect, test } from "bun:test";
import { createSettings } from "..";
import { save } from "../repository";
import { cleanup, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test.each(["retro-fps", "snow-globe", "ai-lab"])(
	"a stored retired theme, %s, opens as the default theme and keeps the rest",
	async (avatarTheme) => {
		const h = await setup();
		const original = h.settings.get();
		const document = {
			...original,
			general: {
				...original.general,
				avatarTheme,
				avatarRibbons: "rich",
				avatarBackgroundColor: "#123456",
				...(avatarTheme === "ai-lab" && {
					aiLabTime: "night",
					aiLabSeason: "winter",
					aiLabWeather: "snow",
				}),
			},
		};
		await h.store.write((db) => save(db, document as never));
		const reopened = await createSettings(h.store, {
			dbPath: h.dbPath,
			env: {},
		});
		expect(reopened.get().general).toEqual({
			...original.general,
			avatarTheme: "ribbons",
			avatarRibbons: "rich",
			avatarBackgroundColor: "#123456",
		});
	},
);

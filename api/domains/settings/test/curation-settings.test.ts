import { afterEach, expect, test } from "bun:test";
import { createSettings } from "..";
import { save as storeDocument } from "../repository";
import { cleanup, cloud, save, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test.each(["world", "review", "history", "disabled"] as const)(
	"startup migrates a profile once for %s and preserves scopes and the saved cloud route",
	async (stage) => {
		const h = await setup();
		const old = h.settings.get();
		cloud(old);
		old.world.curationResourceId = old.routes.llm.fallbackId;
		old.larm.profile = "fixture-conversation";
		old.world.enabled = stage === "world" || stage === "review";
		if (stage === "world") {
			old.world.localCuration = true;
			old.world.localCurationConversationId = "chosen";
		}
		if (stage === "review") old.world.reviewSubjects = ["subject"];
		if (stage === "history")
			old.historyTopicCuration = { conversationId: "chosen" };
		delete old.curationLarmProfile;
		await h.store.write((db) => storeDocument(db, old));

		const reopen = () => createSettings(h.store, { dbPath: h.dbPath, env: {} });
		const migrated = (await reopen()).get();
		expect(migrated).toEqual({
			...old,
			curationLarmProfile: stage === "disabled" ? null : "fixture-conversation",
		});
		const changed = await save(h, {
			...migrated,
			larm: { ...migrated.larm, profile: "fixture-new" },
		});
		expect(changed.curationLarmEpoch).toBe(migrated.curationLarmEpoch);
		expect((await reopen()).get()).toEqual(changed);
		const cleared = await save(h, { ...changed, curationLarmProfile: null });
		expect((await reopen()).get().curationLarmProfile).toBeNull();
		expect(cleared.larm.profile).toBe("fixture-new");
	},
);

test("server-owned route generations do not change the replay fingerprint", async () => {
	const h = await setup();
	const before = h.settings.get();
	const input = {
		requestId: crypto.randomUUID(),
		expectedRevision: before.revision,
		keys: [],
		settings: { ...before, curationLarmProfile: "fixture-curator" },
	};
	const applied = await h.settings.apply(input);
	expect(applied.curationLarmEpoch).toBe(1);
	expect(
		await h.settings.apply({
			...input,
			settings: {
				...input.settings,
				curationLarmEpoch: applied.curationLarmEpoch,
			},
		}),
	).toEqual(applied);
});

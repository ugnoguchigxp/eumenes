import { afterEach, expect, spyOn, test } from "bun:test";
import { settingsSchema } from "../contracts";
import { save } from "../repository";
import { claude, cleanup, cloud, setup } from "./settings.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("repeated permission checks validate an identical document once and keep each snapshot private", async () => {
	const { settings, store } = await setup();
	const snapshot = settings.get();
	cloud(snapshot);
	await store.write((db) => save(db, snapshot));
	const connection = snapshot.connections[0]!;
	const parse = spyOn(settingsSchema, "parse");
	try {
		const copy = settings.get();
		copy.connections[0]!.enabled = false;
		copy.routes.llm.epoch++;
		for (let i = 0; i < 10; i++)
			expect(
				store.read((db) => settings.valid(db, snapshot, "llm", connection)),
			).toBeTrue();
		expect(settings.get()).toEqual(snapshot);
		expect(parse).toHaveBeenCalledTimes(1);
	} finally {
		parse.mockRestore();
	}
});

test("permission checks see uncommitted edits, rollback and a different document at the same revision", async () => {
	const { settings, store } = await setup();
	const snapshot = settings.get();
	cloud(snapshot);
	const connection = snapshot.connections[0]!;
	const valid = (db: Parameters<typeof save>[0]) =>
		settings.valid(db, snapshot, "llm", connection);
	await store.write((db) => save(db, snapshot));
	expect(store.read(valid)).toBeTrue();
	const changed = structuredClone(snapshot);
	changed.routes.llm.cloudAllowed = false;
	await expect(
		store.write((db) => {
			expect(valid(db)).toBeTrue();
			save(db, changed);
			expect(valid(db)).toBeFalse();
			expect(store.read(valid)).toBeTrue();
			throw Error("rollback");
		}),
	).rejects.toThrow("rollback");
	await store.write((db) => {
		expect(valid(db)).toBeTrue();
		save(db, changed);
	});
	expect(store.read(valid)).toBeFalse();
	await store.write((db) =>
		db.query("UPDATE settings_document SET document='{}' WHERE id=1").run(),
	);
	expect(() => store.read(valid)).toThrow();
});

test("an old document whose migration depends on a credential rechecks the credential", async () => {
	const { settings, store } = await setup();
	const legacy = settings.get();
	const { connection } = claude(legacy, "subscription");
	delete legacy.connections[0]!.auth;
	await store.write((db) => save(db, legacy));
	expect(settings.get().connections[0]?.auth).toBe("subscription");
	await store.write((db) =>
		db
			.query("INSERT INTO settings_credentials VALUES(?,?)")
			.run(`${connection}:0`, "fixture"),
	);
	expect(settings.get().connections[0]?.auth).toBe("api-key");
});

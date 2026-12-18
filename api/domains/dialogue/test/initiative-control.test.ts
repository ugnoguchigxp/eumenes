import { test, expect } from "bun:test";
import { join } from "node:path";
import { openStore } from "../../../infrastructure/sqlite";
import {
	dialogueMigrationList,
	openDialogueStore,
	removeDialogueStore,
} from "./store.fixture";
import {
	initiativeOwner,
	readInitiativeControl,
	setInitiativeControl,
} from "../repository/initiative";

test("initiative controls survive a restart, stale commands, overlaps and expiry", async () => {
	const f = openDialogueStore("initiative-");
	let store = f.store;
	const profile = {
		target: { scope: "profile" },
		kind: "experience",
		operationId: crypto.randomUUID(),
		expectedRevision: 0,
		action: { type: "stop", untilMs: null },
	} as const;
	const local = {
		...profile,
		kind: "speech",
		target: { scope: "conversation", id: "ao" },
		operationId: crypto.randomUUID(),
		action: { type: "stop", untilMs: 110 },
	} as const;
	const current = (at: number, id = "ao") =>
		store.read((db) => readInitiativeControl(db, at, { conversationId: id }));
	try {
		const saved = await store.write((db) =>
			setInitiativeControl(db, 5, profile),
		);
		expect(saved.status).toBe("saved");
		await store.write((db) => {
			expect(setInitiativeControl(db, 6, profile)).toEqual(saved);
			expect(setInitiativeControl(db, 6, { ...profile, kind: "all" })).toEqual({
				status: "conflict",
			});
			expect(
				setInitiativeControl(db, 6, {
					...profile,
					operationId: crypto.randomUUID(),
				}),
			).toEqual({ status: "conflict" });
			expect(setInitiativeControl(db, 9, local).status).toBe("saved");
			expect(
				readInitiativeControl(
					db,
					9,
					{},
					{ ...initiativeOwner, principal: "other" },
				).experience,
			).toBe(false);
			expect(
				readInitiativeControl(db, 9, {}, { ...initiativeOwner, agent: "other" })
					.experience,
			).toBe(false);
		});
		await store.close();
		store = openStore(join(f.dir, "db.sqlite3"), dialogueMigrationList());
		const before = current(10);
		expect(before).toMatchObject({
			all: false,
			speech: true,
			experience: true,
			nextAt: 110,
		});
		expect(current(10, "other")).toMatchObject({
			speech: false,
			experience: true,
		});
		expect(current(110)).toMatchObject({
			speech: false,
			experience: true,
			nextAt: null,
		});
		expect(current(110).version).not.toBe(before.version);
		await store.write((db) => {
			setInitiativeControl(db, 111, {
				...profile,
				target: local.target,
				operationId: crypto.randomUUID(),
				action: { type: "release" },
			});
			expect(
				readInitiativeControl(db, 112, { conversationId: "ao" }).experience,
			).toBe(true);
			setInitiativeControl(db, 113, {
				...profile,
				expectedRevision: 1,
				operationId: crypto.randomUUID(),
				action: { type: "release" },
			});
			expect(setInitiativeControl(db, 114, profile)).toEqual(saved);
		});
		expect(current(120).experience).toBe(false);
		await store.write((db) =>
			db.exec("DROP TABLE dialogue_initiative_controls"),
		);
		expect(current(121)).toMatchObject({
			all: true,
			experience: true,
			speech: true,
			available: false,
		});
	} finally {
		await store.close();
		removeDialogueStore(f.dir);
	}
});

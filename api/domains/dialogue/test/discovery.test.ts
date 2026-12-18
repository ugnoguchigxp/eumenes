import { expect, test } from "bun:test";
import { openDialogueStore, removeDialogueStore } from "./store.fixture";
import {
	discoveryJournal,
	discoveryScope,
	forgetDiscoveryInTransaction,
	interestAuthority,
	interestRecords,
	saveInterestInTransaction,
	saveDiscoveryInTransaction,
	type InterestRecord,
} from "../repository/discovery";
import {
	readInitiativeControl,
	setInitiativeControl,
	initiativeOwner,
} from "../repository/initiative";
import { curiosityStorage } from "../repository/curiosity";
const origin = (id: string) => ({
	ref: id,
	version: "1",
	causes: ["original:" + id],
	dependencies: ["memory:" + id],
	conversationIds: ["c-" + id],
});
const entry: InterestRecord = {
	interest: {
		id: "x",
		origin: "own",
		topic: "scales",
		status: "emerging",
		reason: "why here",
		revision: 1,
		createdSeq: 1,
		derivedFrom: null,
		evidence: ["a"],
		lastEngagedAt: null,
	},
	origins: [origin("a")],
	propositions: ["p"],
	exceptions: [],
};
test("a shared interest has a single writer revision, scoped stops, CAS and independently removable evidence", async () => {
	const f = openDialogueStore("interest-v-");
	try {
		await f.store.write((db) => {
			const authority = interestAuthority(db, 1, "x", entry.origins)!;
			expect(saveInterestInTransaction(db, 1, entry, 0, authority)).toBe(
				"saved",
			);
			expect(saveInterestInTransaction(db, 1, entry, 0, authority)).toBe(
				"saved",
			);
			const update: InterestRecord = {
				...entry,
				interest: {
					...entry.interest,
					status: "active",
					evidence: ["a", "b"],
					revision: 2,
				},
				origins: [origin("a"), origin("b")],
			};
			const both = interestAuthority(db, 2, "x", update.origins)!;
			expect(saveInterestInTransaction(db, 2, update, 1, both)).toBe("saved");
			expect(
				saveInterestInTransaction(
					db,
					2,
					{ ...update, interest: { ...update.interest, topic: "different" } },
					1,
					both,
				),
			).toBe("conflict");
			expect(interestRecords(db)).toEqual([update]);
			expect(
				interestRecords(db, { ...initiativeOwner, agent: "other" }),
			).toEqual([]);
			const op = {
				operationId: crypto.randomUUID(),
				target: { scope: "interest", id: "x" },
				kind: "experience",
				expectedRevision: 0,
				action: { type: "stop", untilMs: null },
			} as const;
			setInitiativeControl(db, 4, op);
			expect(saveInterestInTransaction(db, 4, update, 1, both)).toBe("blocked");
			expect(
				readInitiativeControl(db, 5, { interestId: "other" }).experience,
			).toBe(false);
			const journal = discoveryJournal(db);
			saveDiscoveryInTransaction(db, {
				...journal,
				origins: update.origins,
				seen: ["a", "b"],
			});
			expect(() => saveDiscoveryInTransaction(db, journal)).toThrow(
				"discovery_changed",
			);
			curiosityStorage.save(db, {
				scope: discoveryScope(),
				revision: "1",
				asOf: 5,
				coverage: "complete",
				links: [],
				sources: [],
				attempts: [],
				unresolved: ["a"],
				nodes: [],
				blocked: [],
			});
			expect(forgetDiscoveryInTransaction(db, new Set(["memory:a"]))).toBe(
				true,
			);
			expect(interestRecords(db)[0]?.interest).toMatchObject({
				id: "x",
				status: "dormant",
				evidence: ["b"],
				revision: 3,
			});
			expect(JSON.stringify(interestRecords(db))).not.toContain("why here");
			expect(discoveryJournal(db).seen).toEqual(["b"]);
			expect(curiosityStorage.previous(db, discoveryScope())).toBeUndefined();
			expect(forgetDiscoveryInTransaction(db, new Set(["memory:a"]))).toBe(
				false,
			);
			expect(forgetDiscoveryInTransaction(db, new Set(["memory:b"]))).toBe(
				true,
			);
			expect(interestRecords(db)).toHaveLength(0);
			expect(readInitiativeControl(db, 6, { interestId: "x" }).experience).toBe(
				true,
			);
		});
	} finally {
		await f.store.close();
		removeDialogueStore(f.dir);
	}
});

import { expect, test } from "bun:test";
import { collectorHarness, eventsPage, NOW } from "./larm.fixture";
import { emptyLarm } from "../contracts/larm";

test("checkpoint rollback cannot consume a cursor, and source changes cannot leak previous history", async () => {
	const h = collectorHarness(),
		state = emptyLarm(NOW);
	state.cursor = "must-not-commit";
	await expect(
		h.repository.save("source", state, eventsPage().events, () => {
			throw new Error("cancelled");
		}),
	).rejects.toThrow();
	expect(h.repository.read("source").cursor).toBeNull();
	expect(h.repository.events("source")).toHaveLength(0);
	await h.repository.save("source", state, eventsPage().events, () => {});
	expect(h.repository.read("source").cursor).toBe("must-not-commit");
	await h.repository.save("other", emptyLarm(NOW), [], () => {});
	expect(h.repository.events("source")).toHaveLength(0);
	expect(h.repository.read("other").snapshot).toBeUndefined();
});

test("memory cache keeps only the latest 5 events within the 10-minute window and drops legacy SQLite tables", async () => {
	const h = collectorHarness(),
		template = eventsPage().events[1]!;
	const tables = h.store.read((db) =>
		db
			.query(
				"SELECT name FROM sqlite_master WHERE name LIKE 'monitoring_larm_%'",
			)
			.all(),
	);
	expect(tables).toEqual([]);
	const batch = Array.from({ length: 8 }, (_, index) => ({
		...structuredClone(template),
		id: `event:${index + 1}`,
		sequence: String(index + 1),
		occurredAt: new Date(NOW - (8 - index) * 1000).toISOString(),
	}));
	await h.repository.save("source", emptyLarm(NOW), batch, () => {});
	const kept = h.repository.events("source");
	expect(kept.map((item) => item.id)).toEqual([
		"event:4",
		"event:5",
		"event:6",
		"event:7",
		"event:8",
	]);
	expect(h.repository.read("source").localPrunedBefore).toBe(NOW - 6000);
	h.advance(600_001);
	await h.repository.save("source", h.repository.read("source"), [], () => {});
	expect(h.repository.events("source")).toHaveLength(0);
});

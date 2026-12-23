import { afterEach, expect, test } from "bun:test";
import { setupMemory, type MemoryHarness } from "./memory.fixture";
const open: MemoryHarness[] = [];
afterEach(async () => {
	for (const h of open.splice(0)) await h.close();
});

test("the state is read once while nothing is written, and anew right after every write", async () => {
	const h = await setupMemory();
	open.push(h);
	const drink = await h.seed("紅茶が好き", "test.drink");
	const snapshot = () =>
		h.store.readSnapshot((db) => [...h.memory.stateItemsInTransaction(db)]);
	const [first] = snapshot();
	expect(first?.itemId).toBe(drink.id);
	expect(snapshot()[0]).toBe(first!);

	const morning = await h.seed("朝は早い", "test.morning");
	expect(new Set(snapshot().map(({ itemId }) => itemId))).toEqual(
		new Set([drink.id, morning.id]),
	);

	await h.memory.forget({
		conversationId: "c1",
		messageIds: [],
		itemIds: [drink.id],
	});
	expect(snapshot().map(({ itemId }) => itemId)).toEqual([morning.id]);
});

test("a write sees its own changes, and one undone leaves nothing behind", async () => {
	const h = await setupMemory();
	open.push(h);
	await h.seed("紅茶が好き", "test.drink");
	const count = () =>
		h.store.readSnapshot((db) => h.memory.stateItemsInTransaction(db).length);
	expect(count()).toBe(1);
	const undone = h.store.write((db) => {
		expect(h.memory.stateItemsInTransaction(db)).toHaveLength(1);
		db.exec("UPDATE memory_state_item SET status = 'retracted'");
		expect(h.memory.stateItemsInTransaction(db)).toHaveLength(0);
		throw new Error("undone");
	});
	await expect(undone).rejects.toThrow("undone");
	expect(count()).toBe(1);
	await h.store.write((db) =>
		expect(h.memory.stateItemsInTransaction(db)).toHaveLength(1),
	);
});

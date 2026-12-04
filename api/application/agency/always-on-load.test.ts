import { expect, test } from "bun:test";
import { agendaFixture } from "./always-on.fixture";
import { settle } from "../../infrastructure/wait-for";

/** The conversations kept besides the user's (as many as the verification conversations measured on 2026-12-04). */
const OTHERS = 58;

test("a commit that concerns no conversation costs the host one read, whatever the number of conversations: no look at the sources, no write", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		for (let i = 0; i < OTHERS; i++)
			await f.user(`verify-${i}-u`, `verify-${i}`);
		await f.user("user-a");
		for (let i = 0; i < 5; i++) await f.advance(1000);
		await settle();
		expect(f.host.inspect("ao")).not.toBeNull();
		expect(f.host.inspect(`verify-${OTHERS - 1}`)).not.toBeNull();

		const store = f.deps.store;
		const read = store.read.bind(store);
		const write = store.write.bind(store);
		const inputs = f.deps.memory.referenceInputs!;
		const stale = inputs.staleInTransaction.bind(inputs);
		// Only the agency host's own reads and writes count (the fixture's other owners listen to commits as well).
		const byHost = () =>
			(new Error().stack ?? "")
				.split("\n")
				.some(
					(line) =>
						line.includes("/application/agency/") && !line.includes(".test.ts"),
				);
		let reads = 0;
		let statements = 0;
		let writes = 0;
		let looks = 0;
		store.read = ((operation) => {
			if (!byHost()) return read(operation);
			reads++;
			// The statements of the read: their number must not grow with the conversations.
			return read((db) =>
				operation(
					new Proxy(db, {
						get(target, key) {
							const value = Reflect.get(target, key, target);
							if (key !== "query" && key !== "prepare")
								return typeof value === "function" ? value.bind(target) : value;
							return (...args: unknown[]) => {
								statements++;
								return (value as (...a: unknown[]) => unknown).apply(
									target,
									args,
								);
							};
						},
					}),
				),
			);
		}) as typeof store.read;
		store.write = ((operation) => {
			if (byHost()) writes++;
			return write(operation);
		}) as typeof store.write;
		inputs.staleInTransaction = (db, refs) => {
			looks++;
			return stale(db, refs);
		};
		try {
			await write((db) =>
				db.run("CREATE TABLE fixture_unrelated (n INTEGER NOT NULL)"),
			);
			await settle();
			reads = 0;
			statements = 0;
			for (let i = 0; i < 100; i++) {
				await write((db) =>
					db.query("INSERT INTO fixture_unrelated(n) VALUES(?)").run(i),
				);
				await settle();
			}
			expect(reads).toBe(100);
			// The outbox head, the work ledger's results, the epochs, the running replies, the goals: a handful a
			// commit, where reading each conversation would be hundreds.
			expect(statements / reads).toBeLessThanOrEqual(8);
			expect(looks).toBe(0);
			expect(writes).toBe(0);
		} finally {
			store.read = read;
			store.write = write;
			inputs.staleInTransaction = stale;
		}
	} finally {
		await f.close();
	}
}, 60_000);

test("a pump looks again only at the sources of the conversation that changed", async () => {
	const f = await agendaFixture();
	try {
		await f.start();
		for (let i = 0; i < OTHERS; i++)
			await f.user(`verify-${i}-u`, `verify-${i}`);
		await f.user("user-a");
		for (let i = 0; i < 5; i++) await f.advance(1000);
		await settle();
		const inputs = f.deps.memory.referenceInputs!;
		const stale = inputs.staleInTransaction.bind(inputs);
		const looked: string[][] = [];
		inputs.staleInTransaction = (db, refs) => {
			looked.push([...refs]);
			return stale(db, refs);
		};
		try {
			await f.user("user-b");
			for (let i = 0; i < 3; i++) await f.advance(1000);
			// Whatever was looked at is new since the last look: none of the other conversations' sources.
			for (const refs of looked)
				expect(refs.some((ref) => ref.startsWith("verify-"))).toBe(false);
		} finally {
			inputs.staleInTransaction = stale;
		}
	} finally {
		await f.close();
	}
}, 60_000);

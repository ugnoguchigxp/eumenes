/** I2 boundary examples only. This isolated store has no product migrations,
 * real grants, model calls, routing hooks or path into a specialist session. */
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { openStore } from "../../../infrastructure/sqlite";

const day = 24 * 60 * 60 * 1000;
const permit = {
	conversation: "test",
	work: "draft",
	candidate: "candidate",
	previous: "baseline",
	start: 100,
	expires: 100 + day,
	limit: 10,
	budget: 20,
};
const units = z.number().int().nonnegative();
const record = z.strictObject({
	permit: z.strictObject({
		conversation: z.string(),
		work: z.string(),
		candidate: z.string(),
		previous: z.string(),
		start: units,
		expires: units,
		limit: units,
		budget: units,
	}),
	stopped: z.boolean(),
	roots: z.array(z.string().min(1)),
	spent: units,
	pending: units,
});
type History = z.infer<typeof record>;
const fresh = (): History => ({
	permit,
	stopped: false,
	roots: [],
	spent: 0,
	pending: 0,
});
const schema = [
	"CREATE TABLE example(id INTEGER PRIMARY KEY, state TEXT NOT NULL)",
];
const initial = {
	conversation: "test",
	work: "draft",
	candidate: "candidate",
	now: 100,
};
type Subject = typeof initial;

// Test a proposed evidence set against the existing single writer. The only
// durable object here is a disposable test case, never a production trial.
function sandbox() {
	const dir = mkdtempSync(join(tmpdir(), "eumenes-i2-"));
	const path = join(dir, "example.sqlite");
	let store = openStore(path, schema);
	const persist = (bytes: string) =>
		store.write((tx) =>
			tx.run("INSERT OR REPLACE INTO example VALUES (1,?)", [bytes]),
		);
	const save = (state: unknown) => persist(JSON.stringify(state));
	const transact = (s: Subject, f: (history: History) => string) =>
		store.write((tx) => {
			const raw = tx
				.query<{ state: string }, []>("SELECT state FROM example WHERE id=1")
				.get();
			if (!raw) return "stop";
			let state: unknown;
			try {
				state = JSON.parse(raw.state);
			} catch {
				return "stop";
			}
			const checked = record.safeParse(state);
			if (!checked.success) return "stop";
			const h = checked.data,
				p = h.permit;
			if (
				p.conversation !== s.conversation ||
				p.work !== s.work ||
				p.candidate !== s.candidate
			)
				return "baseline";
			if (
				!units.safeParse(s.now).success ||
				h.stopped ||
				s.now < p.start ||
				s.now >= p.expires ||
				JSON.stringify(p) !== JSON.stringify(permit) ||
				h.spent + h.pending > p.budget ||
				new Set(h.roots).size !== h.roots.length ||
				h.roots.length > p.limit
			)
				return "stop";
			const result = f(h);
			tx.run("UPDATE example SET state=? WHERE id=1", [JSON.stringify(h)]);
			return result;
		});
	return {
		save,
		persist,
		admit: (root: string, s = initial) =>
			transact(s, (h) => {
				if (!root.trim()) return "stop";
				if (h.roots.includes(root)) return "same_receipt";
				if (h.roots.length >= h.permit.limit) return "baseline";
				h.roots.push(root);
				return "accepted";
			}),
		execute: (root: string, reserve: number, s = initial) =>
			transact(s, (h) => {
				if (
					!units.safeParse(reserve).success ||
					!h.roots.includes(root) ||
					h.pending + h.spent + reserve > h.permit.budget
				)
					return "stop";
				h.pending += reserve;
				return "execute";
			}),
		adopt: (root: string, s = initial) =>
			transact(s, (h) => (h.roots.includes(root) ? "adopt" : "stop")),
		revoke: () =>
			transact(initial, (h) => {
				h.stopped = true;
				return "revoked";
			}),
		async restart() {
			await store.close();
			store = openStore(path, schema);
		},
		async close() {
			await store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
function scenario(
	name: string,
	run: (s: ReturnType<typeof sandbox>) => Promise<void>,
) {
	test(name, async () => {
		const s = sandbox();
		try {
			await run(s);
		} finally {
			await s.close();
		}
	});
}
scenario(
	"I2: scope and time must match before admission, execution and adoption",
	async (s) => {
		await s.save(fresh());
		for (const scope of [
			{ conversation: "other" },
			{ work: "other" },
			{ candidate: "new" },
		]) {
			const other = { ...initial, ...scope };
			expect(await s.admit("root", other)).toBe("baseline");
			expect(await s.execute("root", 1, other)).toBe("baseline");
			expect(await s.adopt("root", other)).toBe("baseline");
		}
		expect(await s.admit("root", { ...initial, now: 99 })).toBe("stop");
		expect(await s.admit("root")).toBe("accepted");
		expect(await s.execute("root", 1)).toBe("execute");
		expect(await s.adopt("root", { ...initial, now: permit.expires - 1 })).toBe(
			"adopt",
		);
		const expired = { ...initial, now: permit.expires };
		expect(await s.adopt("root", expired)).toBe("stop");
		expect(await s.execute("root", 1, expired)).toBe("stop");
		expect(await s.admit("new", expired)).toBe("stop");
	},
);
scenario(
	"I2: the tenth request wins once, questions and repairs share its original ID across reopen",
	async (s) => {
		await s.save(fresh());
		for (let i = 0; i < 9; i++) expect(await s.admit("r" + i)).toBe("accepted");
		expect(await Promise.all([s.admit("10"), s.admit("11")])).toEqual([
			"accepted",
			"baseline",
		]);
		await s.restart();
		for (let i = 0; i < 3; i++)
			expect(await s.admit("10")).toBe("same_receipt");
		expect(await s.admit("11")).toBe("baseline");
		expect(await s.execute("10", 1)).toBe("execute");
		expect(await s.execute("11", 1)).toBe("stop");
	},
);
scenario(
	"I2: pending cost counts before dispatch; revocation blocks a late result after restart",
	async (s) => {
		await s.save({ ...fresh(), roots: ["r"], spent: 17, pending: 2 });
		expect(await Promise.all([s.execute("r", 1), s.execute("r", 1)])).toEqual([
			"execute",
			"stop",
		]);
		await s.restart();
		expect(await s.execute("r", 1)).toBe("stop");
		expect(await s.revoke()).toBe("revoked");
		await s.restart();
		expect(await s.adopt("r")).toBe("stop");
		expect(await s.execute("r", 0)).toBe("stop");
		expect(await s.admit("other")).toBe("stop");
	},
);
scenario(
	"I2: missing or inconsistent recovery evidence cannot create a new allowance",
	async (s) => {
		expect(await s.admit("new")).toBe("stop");
		await s.persist("{");
		await s.restart();
		expect(await s.admit("new")).toBe("stop");
		await s.save({ ...fresh(), roots: ["r"], spent: 20 });
		expect(await s.execute("r", -1)).toBe("stop");
		expect(await s.execute("r", NaN)).toBe("stop");
		expect(await s.execute("r", 1)).toBe("stop");
		expect(await s.admit("")).toBe("stop");
		expect(await s.adopt("r", { ...initial, now: NaN })).toBe("stop");
		for (const broken of [
			{ pending: null },
			{ stopped: undefined },
			{ spent: 21 },
			{ roots: ["r", "r"] },
			{ permit: { ...permit, expires: permit.expires + 1 } },
			{ permit: { ...permit, previous: "changed" } },
		]) {
			await s.save({ ...fresh(), ...broken });
			await s.restart();
			expect(await s.admit("new")).toBe("stop");
		}
	},
);

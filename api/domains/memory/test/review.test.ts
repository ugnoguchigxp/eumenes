import { afterEach, expect, test, spyOn } from "bun:test";
import { createMemoryReview, type MemoryReview } from "../service/review";
import {
	memoryReviewMigration,
	reviewApplicabilityMigration,
} from "../repository/review";
import { putMarks } from "../repository/marks";
import { saveItem, setupMemory, type MemoryHarness } from "./memory.fixture";

let h: MemoryHarness;
let review: MemoryReview;
let route: string | null;
const answer = {
	bounds: "same",
	period: "same",
	conditions: "same",
	relation: "equivalent",
	left: "L1",
	right: "R1",
} as const;
afterEach(async () => {
	await h?.close();
});
async function setup() {
	h = await setupMemory({ extraMigrations: [memoryReviewMigration.sql] });
	route = "selection-v1";
	review = createMemoryReview({
		...h,
		now: () => Date.parse(h.time.now),
		conversationIds: ["c1"],
		route: () => route,
	});
}
async function seed(
	semanticKey: string,
	text: string,
	explicit = true,
	conversationId = "c1",
	negated = false,
) {
	const messageId = await h.say("user", text, conversationId);
	return saveItem(h.store, h.memory, {
		messageId,
		conversationId,
		semanticKey,
		text,
		kind: "preference",
		explicit,
		polarity: negated ? "negated" : "affirmed",
	});
}
const normal = () => seed("report.first", "普段の報告は結論から");
const alias = () => seed("report.alias", "いつもの報告は結論を先に");
const sync = () => h.store.write(review.sync);
const list = () => h.store.read(review.list);
const pending = () => h.store.read(review.pending);
const peek = (
	ordered: { id: string; revision: number }[],
	surface: "profile" | "search" | "agency" = "search",
	limit = 10,
	exclude = "",
) =>
	h.store.write((db) =>
		review.preview(db, {
			ordered,
			surface,
			fits: (ids, id) => id !== exclude && ids.length < limit,
		}),
	);
async function link(
	a: string,
	b: string,
	relation: Parameters<MemoryReview["adopt"]>[2]["relation"] = "equivalent",
) {
	await h.store.write((db) => {
		for (const { key } of review.pending(db)) {
			const p = review.prepare(db, key)!;
			if (
				[p.data.left.text, p.data.right.text].sort().join() !==
				[a, b].sort().join()
			)
				continue;
			expect(
				review.adopt(db, p.ticket, { ...answer, relation }, "fixture-model"),
			).toBe("applied");
			return;
		}
		throw Error("pair_missing");
	});
}

test("a bare equivalent from the 10 o'clock regression cannot hide the inclusive boundary", async () => {
	await setup();
	const a = await seed("entry.after", "入館が10時より後の場合は裏口を使う");
	const b = await seed("entry.from", "入館が10時以降の場合は裏口を使う");
	await sync();
	const key = pending()[0]!.key;
	const p = h.store.read((db) => review.prepare(db, key))!;
	// The original live answer had both genuine references, but no boundary comparison.
	const legacy = { left: "L1", right: "R1", relation: "equivalent" };
	const adopt = (output: unknown) =>
		h.store.write((db) =>
			review.adopt(db, p.ticket, output as never, "fixture-model"),
		);
	const status = await adopt(legacy);
	expect((await peek([a, b])).map((r) => r.id)).toEqual([a.id, b.id]);
	expect(status).toBe("invalid");
	const compared = {
		...legacy,
		bounds: "unequal",
		period: "same",
		conditions: "same",
	};
	expect(await adopt(compared)).toBe("invalid");
	expect(list()).toHaveLength(0);
	expect(pending().map((r) => r.key)).toEqual([key]);
	expect(await adopt({ ...compared, relation: "conditional" })).toBe("applied");
	for (const surface of ["profile", "search", "agency"] as const)
		expect((await peek([b, a], surface)).map((r) => r.id)).toEqual([
			b.id,
			a.id,
		]);
});

test("only complete and matching applicability permits a paraphrase, with both witnesses", async () => {
	await setup();
	const a = await seed("cost.min", "税込み千円以上のときは明細を保管する");
	const b = await seed(
		"cost.other",
		"税込価格がちょうど1000円かそれを超えたら明細を保管する",
	);
	await sync();
	const p = h.store.read((db) => review.prepare(db, pending()[0]!.key))!;
	const selected = answer;
	for (const field of ["bounds", "period", "conditions"] as const) {
		for (const mismatch of ["unequal", "unknown"] as const)
			expect(
				await h.store.write((db) =>
					review.adopt(
						db,
						p.ticket,
						{ ...selected, [field]: mismatch },
						"fixture-model",
					),
				),
			).toBe("invalid");
	}
	expect(
		await h.store.write((db) =>
			review.adopt(db, p.ticket, selected, "fixture-model"),
		),
	).toBe("applied");
	const shown = await peek([a, b]);
	expect(shown).toHaveLength(1);
	expect(shown[0]!.sources.map((s) => s.source.id)).toEqual([
		...a.sourceMessageIds,
		...b.sourceMessageIds,
	]);
});

test("upgrading an isolated DB rechecks old equivalents and keeps the other decisions and pending keys", async () => {
	await setup();
	const a = await normal(),
		b = await alias(),
		c = await seed("report.priority", "速報は経緯が先");
	await sync();
	await link(a.text, b.text);
	await link(a.text, c.text, "conditional");
	expect(await peek([a, b])).toHaveLength(1);
	const original = list();
	const key = original.find((r) => r.relation === "equivalent")!.key;
	const waiting = pending().map((r) => r.key);
	const state = h.memory.list();
	await h.store.write((db) => db.exec(reviewApplicabilityMigration.sql));
	expect(list()).toEqual(original.filter((r) => r.key !== key));
	expect(
		pending()
			.map((r) => r.key)
			.sort(),
	).toEqual([...waiting, key].sort());
	expect(await peek([a, b])).toHaveLength(2);
	expect(h.memory.list()).toEqual(state);
	await link(b.text, a.text);
	expect(await peek([a, b])).toHaveLength(1);
});

test("one displayed synonym frees space for the exception and keeps both witnessed versions without a State merge", async () => {
	await setup();
	const a = await normal(),
		b = await alias(),
		c = await seed("report.issue", "障害報告だけは発生時刻が先");
	const before = h.memory.list();
	await sync();
	await link(a.text, b.text);
	await link(a.text, c.text, "conditional");
	await link(b.text, c.text, "changed");
	const result = await peek([a, b, c], "profile", 2);
	expect(result.map((r) => r.text)).toEqual([a.text, c.text]);
	expect(result[0]!.sources.map((s) => s.source.id)).toEqual([
		...a.sourceMessageIds,
		...b.sourceMessageIds,
	]);
	expect(
		result[0]!.sources.every((s) => s.refs.length === 2 && s.source.range),
	).toBe(true);
	expect((await peek([a, b, c], "search", 2, a.id)).map((r) => r.id)).toEqual([
		b.id,
		c.id,
	]);
	expect(h.memory.list()).toEqual(before);
	expect(pending()).toHaveLength(0);
	expect(
		JSON.stringify(
			h.store.read((db) => db.query("SELECT * FROM memory_review_pair").all()),
		),
	).not.toContain(a.text);
});

test("no transitive collapse in any order; confirmed memory is never hidden behind an inference", async () => {
	await setup();
	const a = await normal(),
		b = await alias(),
		c = await seed("report.third", "通常の報告は結論を最初に");
	await sync();
	await link(a.text, b.text);
	await link(b.text, c.text);
	for (const order of [
		[a, b, c],
		[b, c, a],
		[c, a, b],
		[b, a, c],
		[a, c, b],
		[c, b, a],
	]) {
		const groups = await peek(order);
		expect(groups).toHaveLength(2);
		expect(groups.flatMap((g) => g.sources.map((s) => s.id)).sort()).toEqual(
			[a.id, b.id, c.id].sort(),
		);
	}
	await link(a.text, c.text);
	expect(await peek([c, b, a])).toHaveLength(1);
	const d = await seed("report.inferred", "普段の報告では結論を先に", false);
	await sync();
	await link(d.text, a.text);
	expect(await peek([d, a])).toHaveLength(2);
	expect((await peek([d, a], "profile")).map((r) => r.id)).toEqual([a.id]);
});

test("source correction, same-text restoration and retraction revoke late tickets without touching the independent peer", async () => {
	await setup();
	const a = await normal(),
		b = await alias();
	await sync();
	const key = pending()[0]!.key;
	const p = h.store.read((db) => review.prepare(db, key))!;
	const messageId = a.sourceMessageIds[0]!;
	await h.conversation.correct({ messageId, text: "訂正後です" });
	expect(h.store.read((db) => review.current(db, p.ticket))).toBe(false);
	await h.conversation.correct({ messageId, text: a.text });
	await sync();
	expect(
		await h.store.write((db) =>
			review.adopt(db, p.ticket, answer, "fixture-model"),
		),
	).toBe("stale");
	expect(pending()[0]!.key).not.toBe(key);
	await link(a.text, b.text);
	expect(await peek([a, b])).toHaveLength(1);
	await h.conversation.retract({ messageId });
	expect(list()).toEqual([]);
	expect((await peek([a, b])).map((r) => r.id)).toEqual([b.id]);
});

test.each(["forget", "stop", "correction", "suppress"])(
	"protect a displayed peer on %s until confirmation, preserving the exception",
	async (action) => {
		await setup();
		const a = await normal(),
			b = await alias(),
			c = await seed("report.issue", "障害報告だけは発生時刻が先");
		await sync();
		await link(a.text, b.text);
		await peek([a, b, c]);
		if (action === "forget") await h.forget([a.id]);
		if (action === "stop") await h.stop(a.id, a.revision);
		if (action === "correction") {
			const text = "これからの報告は経緯から";
			const messageId = await h.say("user", text);
			const [result] = await h.curate([
				{
					op: "update",
					itemId: a.id,
					revision: a.revision,
					text,
					quote: text,
					messageId,
				},
			]);
			expect(result?.status).toBe("applied");
		}
		if (action === "suppress") {
			await h.store.write((db) => {
				const result = h.memory.suppressInTransaction(db, {
					conversationId: "c1",
					sourceRunId: "suppress",
					target: { itemId: a.id, revision: a.revision },
				});
				expect(result.status).toBe("applied");
			});
		}
		const order = [a, b, c];
		for (const surface of ["search", "profile", "agency"] as const)
			expect((await peek(order, surface)).map((r) => r.id)).toEqual([c.id]);
		await sync();
		expect(list()).toEqual([]);
		expect(h.memory.list().some((r) => r.id === b.id)).toBe(true);
		await h.store.write((db) => review.retain(db, b.id, b.revision));
		expect((await peek([b, c])).map((r) => r.id)).toEqual([b.id, c.id]);
		if (action === "suppress") {
			await h.store.write((db) =>
				h.memory.releaseSuppressionInTransaction(db, {
					conversationId: "c1",
					sourceRunId: "release",
					target: { itemId: a.id, revision: a.revision },
				}),
			);
			await sync();
			await link(a.text, b.text);
			expect((await peek([b, a])).map((r) => r.id)).toEqual([b.id, a.id]);
		}
	},
);

test("a rolled back or replayed answer does not advance the pair twice; invalid labels and an old assignment cannot be adopted", async () => {
	await setup();
	await normal();
	await alias();
	await sync();
	expect(pending()).toHaveLength(1);
	const key = pending()[0]!.key;
	const p = h.store.read((db) => review.prepare(db, key))!;
	const adopt = () =>
		h.store.write((db) => review.adopt(db, p.ticket, answer, "fixture-model"));
	await expect(
		h.store.write((db) => {
			review.adopt(db, p.ticket, answer, "fixture-model");
			throw Error("rollback");
		}),
	).rejects.toThrow("rollback");
	expect(pending()).toHaveLength(1);
	expect(list()).toEqual([]);
	expect(
		await h.store.write((db) =>
			review.adopt(
				db,
				p.ticket,
				{ ...answer, left: "R1" } as never,
				"fixture-model",
			),
		),
	).toBe("invalid");
	expect(await adopt()).toBe("applied");
	expect(await adopt()).toBe("stale");
	route = null;
	expect(list()).toEqual([]);
	route = "selection-v2";
	expect(list()).toHaveLength(1);
});

test("scope, time, permission and polarity are checked before selection, adoption and display", async () => {
	await setup();
	const a = await normal(),
		b = await alias();
	await seed("report.out", "報告は結論から", true, "another");
	const neg = await seed("report.neg", "報告は結論から", true, "c1", true);
	await sync();
	expect(pending()).toHaveLength(3);
	for (const { key } of pending()) {
		const p = h.store.read((db) => review.prepare(db, key))!;
		if (p.data.left.polarity === p.data.right.polarity) continue;
		expect(
			await h.store.write((db) =>
				review.adopt(db, p.ticket, answer, "fixture-model"),
			),
		).toBe("invalid");
	}
	await link(a.text, b.text);
	await h.store.write((db) => {
		putMarks(db, neg.id, { aboutOther: true });
		putMarks(db, a.id, { sensitive: true });
	});
	expect(list()).toEqual([]);
	await sync();
	expect(pending()).toEqual([]);
	expect((await peek([a, neg, b])).map((r) => r.id)).toEqual([b.id]);
});

test("supplement one missing direct edge outside the initial ranking and never infer through a chain", async () => {
	await setup();
	const a = await seed("aa", "紅茶"),
		b = await seed("bb", "紅茶 緑茶"),
		c = await seed("cc", "緑茶");
	await sync();
	expect(pending()).toHaveLength(2);
	await link(a.text, b.text);
	await link(b.text, c.text);
	expect(pending()).toHaveLength(1);
	expect(await peek([b, a, c])).toHaveLength(2);
	await link(a.text, c.text, "different");
	expect(await peek([b, a, c])).toHaveLength(2);
	expect(pending()).toHaveLength(0);
});

test("a missing versioned message on a fresh DB prevents only that source's comparisons", async () => {
	await setup();
	const a = await normal(),
		b = await alias(),
		c = await seed("report.third", "報告の先頭には結論");
	const refs = h.memory.referenceInputs;
	const capture = refs.captureInTransaction;
	const spy = spyOn(refs, "captureInTransaction").mockImplementation(
		(db, ids) => {
			const input = capture(db, ids);
			return {
				...input,
				sources: input.sources.filter(
					(s) => refs.targetOf(s)?.id !== a.sourceMessageIds[0],
				),
			};
		},
	);
	try {
		expect(h.store.read((db) => h.memory.forgetSeqInTransaction(db))).toBe(0);
		await sync();
		expect(pending()).toHaveLength(1);
		await link(b.text, c.text);
		expect(list()[0]!.ids.sort()).toEqual([b.id, c.id].sort());
	} finally {
		spy.mockRestore();
	}
});

test("time ends a comparison before another write; the ranked recall stays independent of the preview", async () => {
	await setup();
	const a = await normal(),
		text = "報告の冒頭に結論を置く";
	const b = await saveItem(h.store, h.memory, {
		messageId: await h.say("user", text),
		text,
		conversationId: "c1",
		kind: "preference",
		semanticKey: "report.short",
		validUntil: "2026-10-14",
	});
	await sync();
	await link(a.text, b.text, "conditional");
	const result = h.memory.recall({
		text: "報告",
		shown: new Set(),
		omitShown: false,
		minScore: 0,
		limit: 21,
	})!;
	expect(result.items).toHaveLength(2);
	expect((await peek(result.items)).map((r) => r.id)).toEqual(
		result.items.map((m) => m.id),
	);
	h.time.now = "2026-10-17T01:00:00.000Z";
	expect(list()).toHaveLength(0);
	expect((await peek(result.items)).map((r) => r.id)).toEqual([a.id]);
	await sync();
	expect(pending()).toHaveLength(0);
});

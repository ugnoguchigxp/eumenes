import { expect, test } from "bun:test";
import { buildProjection, planAssertionTransition } from "eumenes-world-model";
import { sha256Hex } from "../../../infrastructure/digest";
import type {
	ConsolidationIdentity,
	ConsolidationMode,
} from "../contracts/consolidation";
import { createWorldDocuments } from "../service/documents";
import { createWorldReviews } from "../service/reviews";
import {
	ACCESS,
	NOW,
	PURPOSE,
	SCOPE,
	adoptPlan,
	claim,
	currentRef,
	entityOp,
	keyOf,
	registerClaim,
	request,
} from "./fixture";
import {
	backupDatabase,
	openLife,
	reopenLife,
	restoreDatabase,
	type Life,
} from "./lifecycle-fixture";

const identity: ConsolidationIdentity = {
	origin: "evaluation",
	caseId: "move-a",
	episodeId: "episode-a",
	propositionId: "destination",
};
const route = "reserved-local-route";
const read = { access: ACCESS, scope: SCOPE, asOf: NOW };
const quotes = {
	left: "引っ越し先を川崎に変更しました。",
	right: "転居先を川崎に変更しました。",
};

async function begin(mode: ConsolidationMode) {
	const h = await openLife();
	try {
		expect((await h.lifecycle.recoverWorld()).status).toBe("open");
		expect((await h.world.apply(entityOp())).status).toBe("applied");
		await h.store.write((db) => h.world.consolidation.setMode(db, SCOPE, mode));
		const reviews = createWorldReviews(h.world, PURPOSE);
		reviews.configure(
			() => ["svc-1"],
			undefined,
			undefined,
			() => route,
		);
		return { h, reviews };
	} catch (error) {
		await h.cleanup();
		throw error;
	}
}

async function message(h: Life, id: string, text: string, conversationId = id) {
	await h.conversation.append({
		id,
		text,
		conversationId,
		role: "user",
		createdAt: "2026-12-19T00:00:00Z",
		runId: null,
	});
}

async function existingClaim(
	h: Life,
	id: string,
	source: string,
	predicate: string,
	binding?: ConsolidationIdentity,
) {
	const ref = currentRef(h, source);
	const draft = claim(id, [ref], {
		predicate,
		payload: { kind: "value", value: { kind: "string", value: "川崎" } },
	});
	expect((await h.world.apply(registerClaim(id, draft))).status).toBe(
		"applied",
	);
	await h.store.write((db) => {
		if (binding)
			expect(
				h.world.consolidation.bind(db, read, { id, revision: 1 }, binding, ref),
			).toBe(true);
		expect(
			h.world.applyInWriter(
				db,
				request("adopt-" + id, {
					kind: "assertion.transition",
					plan: adoptPlan(id, 1),
				}),
			).status,
		).toBe("applied");
	});
}

async function fixture(h: Life, right = identity, sameEvidence = false) {
	await message(h, "source-a", quotes.left);
	await message(h, "context-b", "引っ越しの話です。", "source-b");
	await message(h, "source-b", quotes.right);
	await existingClaim(h, "a", "source-a", "引っ越し先", identity);
	await existingClaim(
		h,
		"b",
		sameEvidence ? "source-a" : "source-b",
		sameEvidence ? "引っ越し先" : "転居先",
		right,
	);
}

async function visible(h: Life) {
	const result = await h.world.read(read);
	if (result.status !== "ready") return result.status;
	const projection = buildProjection(
		{ contractVersion: 1, snapshot: result.snapshot },
		sha256Hex,
	);
	if (!projection.ok) throw new Error("projection_failed");
	return projection.value.entries.map((a) => a.id).sort();
}

const classify = (
	ctx: Awaited<ReturnType<typeof begin>>,
	prepared: NonNullable<ReturnType<typeof ctx.reviews.prepare>>,
) =>
	ctx.h.store.write((db) =>
		ctx.reviews.adopt(
			db,
			prepared,
			{
				pairs: prepared.data.map(({ ref, left, right }) => ({
					ref,
					classification: "duplicate",
					consolidation: {
						representative: "left",
						leftQuote: left.originals[0]!.quote,
						rightQuote: right.originals[0]!.quote,
					},
				})),
			},
			route,
		),
	);

const prepare = ({ h, reviews }: Awaited<ReturnType<typeof begin>>) =>
	h.store.readSnapshot((db) => reviews.prepare(db, SCOPE, { route }))!;

test("isolated World rejects semantic merging across cases, evaluation origins, and episodes even with a duplicate model judgment", async () => {
	for (const other of [
		{ ...identity, caseId: "move-b" },
		{ ...identity, origin: "usage" as const },
		{ ...identity, episodeId: "episode-b" },
		{ ...identity, propositionId: "other-fact" },
	]) {
		const context = await begin("semantic");
		const { h } = context;
		try {
			await fixture(h, other);
			const prepared = prepare(context);
			expect(prepared.data[0]?.context).toBeUndefined();
			expect(await classify(context, prepared)).toBe("applied");
			expect(await visible(h)).toEqual(["a", "b"]);
			expect(
				h.store.read((db) => h.world.consolidation.pairs(db, SCOPE)),
			).toEqual([]);
		} finally {
			await h.cleanup();
		}
	}
});

test("preview does not alter reads, exact duplicates run without a model, and a later semantic stage can select a representative", async () => {
	const exact = await begin("preview");
	try {
		const { h, reviews } = exact;
		await fixture(h, identity, true);
		expect(h.store.readSnapshot((db) => reviews.hasExact(db, SCOPE))).toBe(
			true,
		);
		await h.store.write((db) => reviews.applyExact(db, SCOPE));
		expect(await visible(h)).toEqual(["a", "b"]);
		await h.store.write((db) =>
			h.world.consolidation.setMode(db, SCOPE, "exact"),
		);
		await h.store.write((db) => reviews.applyExact(db, SCOPE));
		expect(await visible(h)).toEqual(["a"]);
		expect(h.store.readSnapshot((db) => reviews.hasExact(db, SCOPE))).toBe(
			false,
		);
	} finally {
		await exact.h.cleanup();
	}
	const semantic = await begin("semantic");
	try {
		await fixture(semantic.h);
		const prepared = prepare(semantic);
		expect(await classify(semantic, prepared)).toBe("applied");
		expect(await visible(semantic.h)).toEqual(["a"]);
		expect(await classify(semantic, prepared)).toBe("applied");
		expect(
			semantic.h.store.readSnapshot((db) =>
				semantic.h.world.consolidation.pairs(db, SCOPE),
			),
		).toHaveLength(1);
	} finally {
		await semantic.h.cleanup();
	}
});

test("a neighboring correction and reversion invalidate a pending review and split an applied group until reviewed again", async () => {
	const context = await begin("semantic");
	const { h } = context;
	try {
		await fixture(h);
		const pending = prepare(context);
		expect(
			pending.data[0]?.context?.[1].map((row) => row.stamp.ref.id),
		).toContain("context-b");
		await h.conversation.correct({
			messageId: "context-b",
			text: "別の引っ越しの話です。",
		});
		await h.conversation.correct({
			messageId: "context-b",
			text: "引っ越しの話です。",
		});
		expect(await classify(context, pending)).toBe("stale");
		expect(await visible(h)).toEqual(["a", "b"]);
		expect(await classify(context, prepare(context))).toBe("applied");
		expect(await visible(h)).toEqual(["a"]);
		await message(h, "followup-b", "話を続けます。", "source-b");
		expect(await visible(h)).toEqual(["a", "b"]);
		expect(await classify(context, prepare(context))).toBe("applied");
		expect(await visible(h)).toEqual(["a"]);
		await h.conversation.correct({
			messageId: "context-b",
			text: "先ほどの件は取り消しです。",
		});
		expect(await visible(h)).toEqual(["a", "b"]);
		expect(prepare(context).pairs.size).toBe(1);
	} finally {
		await h.cleanup();
	}
});

test("a later pair is rechecked after another join and cannot pull in an unconfirmed third claim", async () => {
	const context = await begin("semantic");
	const { h, reviews } = context;
	try {
		await fixture(h);
		await message(h, "source-c", "引越先は川崎です。");
		await existingClaim(h, "c", "source-c", "引越先", identity);
		const pair = (left: string, right: string) => {
			const batch = prepare(context);
			const targets = [...batch.pairs].filter(
				([, row]) => row.leftId === left && row.rightId === right,
			);
			expect(targets).toHaveLength(1);
			const pairs = new Map(targets);
			return {
				...batch,
				pairs,
				data: batch.data.filter(({ ref }) => pairs.has(ref)),
			};
		};
		const earlier = pair("a", "b");
		const concurrent = pair("b", "c");
		expect(await classify(context, earlier)).toBe("applied");
		expect(await classify(context, concurrent)).toBe("stale");
		expect(await classify(context, pair("b", "c"))).toBe("applied");
		expect(await visible(h)).toEqual(["a", "c"]);
		expect(await classify(context, pair("a", "c"))).toBe("applied");
		expect(await visible(h)).toEqual(["a"]);
		expect(h.store.readSnapshot((db) => reviews.hasUnchecked(db, SCOPE))).toBe(
			false,
		);
	} finally {
		await h.cleanup();
	}
});

test("a forgotten neighboring message only invalidates the pair that depended on it", async () => {
	const context = await begin("semantic");
	const { h } = context;
	try {
		await fixture(h);
		const anotherCase = { ...identity, caseId: "second-move" };
		await message(h, "source-c", quotes.left);
		await message(h, "source-d", quotes.right);
		await existingClaim(h, "c", "source-c", "引っ越し先", anotherCase);
		await existingClaim(h, "d", "source-d", "転居先", anotherCase);
		const prepared = prepare(context);
		expect(prepared.data.filter((row) => row.context)).toHaveLength(2);
		const forget = {
			forgetId: "forget-neighbor",
			scope: SCOPE,
			reasonCode: "SOURCE_FORGOTTEN" as const,
			roots: [{ kind: "source" as const, id: keyOf("context-b") }],
		};
		await h.store.write((db) =>
			h.lifecycle.acceptForgetInTransaction(db, forget),
		);
		expect((await h.lifecycle.resumeForget(forget.forgetId)).complete).toBe(
			true,
		);
		expect(await classify(context, prepared)).toBe("applied");
		expect(await visible(h)).toEqual(["a", "b", "c"]);
		const next = prepare(context);
		expect(next.data.every((row) => !row.context)).toBe(true);
	} finally {
		await h.cleanup();
	}
});

test("a confirmed correction of the representative cannot expose the distinct old claim after reopening", async () => {
	const context = await begin("semantic");
	let { h } = context;
	try {
		await fixture(h);
		expect(await classify(context, prepare(context))).toBe("applied");
		expect(await visible(h)).toEqual(["a"]);
		const beforeCorrection = backupDatabase(h);
		await message(h, "correction", "川崎ではなく横浜に変更しました。");
		const transition = planAssertionTransition({
			contractVersion: 1,
			scope: SCOPE,
			current: {
				id: "a",
				revision: 2,
				scope: SCOPE,
				lifecycle: "active",
				origin: "user_report",
			},
			expectedRevision: 2,
			request: { action: "supersede", replacementRevision: 3 },
			registeredAdoptionRules: [],
		});
		if (!transition.ok || transition.value.status !== "planned")
			throw new Error("correction_plan_failed");
		expect(
			(
				await h.world.apply(
					request("correct-a", {
						kind: "assertion.transition",
						plan: transition.value.plan,
						replacement: claim("corrected-a", [currentRef(h, "correction")], {
							id: "a",
							revision: 3,
							predicate: "引っ越し先",
							supersedes: [{ id: "a", revision: 2 }],
							payload: {
								kind: "value",
								value: { kind: "string", value: "横浜" },
							},
						}),
					}),
				)
			).status,
		).toBe("applied");
		expect(
			(
				await h.world.apply(
					request("adopt-correction", {
						kind: "assertion.transition",
						plan: adoptPlan("a", 3),
					}),
				)
			).status,
		).toBe("applied");
		expect(await visible(h)).toEqual(["a"]);
		await message(h, "old-import", quotes.left);
		await existingClaim(h, "reimport", "old-import", "引っ越し先", identity);
		expect(await visible(h)).toEqual(["a"]);
		h = await reopenLife(h);
		expect((await h.lifecycle.recoverWorld()).status).toBe("open");
		expect(await visible(h)).toEqual(["a"]);
		const view = await h.world.read(read);
		expect(
			view.status === "ready" &&
				view.snapshot.assertions.find((item) => item.id === "a")?.payload,
		).toEqual({ kind: "value", value: { kind: "string", value: "横浜" } });
		h = await restoreDatabase(h, beforeCorrection);
		expect((await h.lifecycle.recoverWorld({ restored: true })).status).toBe(
			"open",
		);
		expect(await visible(h)).toEqual([]);
	} finally {
		await h.cleanup();
	}
});

test("owner undo keeps the pair separate after a repeated model response and database restore", async () => {
	const context = await begin("semantic");
	let { h } = context;
	try {
		await fixture(h);
		const prepared = prepare(context);
		expect(await classify(context, prepared)).toBe("applied");
		const beforeUndo = backupDatabase(h);
		const documents = createWorldDocuments(h.store, h.world);
		const { pair } = documents.consolidationStatus(SCOPE).items[0]!;
		await h.store.write((db) =>
			documents.undoConsolidationInTransaction(
				db,
				SCOPE,
				pair.id,
				pair.preparedKey,
				"owner-undo",
			),
		);
		expect(await visible(h)).toEqual(["a", "b"]);
		expect(await classify(context, prepared)).toBe("stale");
		h = await restoreDatabase(h, beforeUndo);
		expect((await h.lifecycle.recoverWorld({ restored: true })).status).toBe(
			"open",
		);
		expect(await visible(h)).toEqual(["a", "b"]);
		const reviews = createWorldReviews(h.world, PURPOSE);
		reviews.configure(
			() => ["svc-1"],
			undefined,
			undefined,
			() => route,
		);
		const fresh = { h, reviews };
		expect(prepare(fresh)).toBeNull();
		expect(await visible(h)).toEqual(["a", "b"]);
	} finally {
		await h.cleanup();
	}
});

test("source-only forget keeps independent evidence, while fact forget removes both claims even after backup restore", async () => {
	for (const kind of ["source", "assertion"] as const) {
		const context = await begin("semantic");
		let { h } = context;
		try {
			await fixture(h);
			expect(await classify(context, prepare(context))).toBe("applied");
			expect(await visible(h)).toEqual(["a"]);
			const backup = backupDatabase(h);
			const forget = {
				forgetId: "forget-consolidation",
				scope: SCOPE,
				reasonCode:
					kind === "source"
						? ("SOURCE_FORGOTTEN" as const)
						: ("FORGET_REQUESTED" as const),
				roots: [
					kind === "source"
						? { kind, id: keyOf("source-a") }
						: { kind, id: "a", revision: 2 },
				],
			};
			await h.store.write((db) =>
				h.lifecycle.acceptForgetInTransaction(db, forget),
			);
			expect(await visible(h)).toBe("blocked");
			expect((await h.lifecycle.resumeForget(forget.forgetId)).complete).toBe(
				true,
			);
			expect(await visible(h)).toEqual(kind === "source" ? ["b"] : []);
			h = await restoreDatabase(h, backup);
			expect((await h.lifecycle.recoverWorld({ restored: true })).status).toBe(
				"open",
			);
			expect(await visible(h)).toEqual(kind === "source" ? ["b"] : []);
		} finally {
			await h.cleanup();
		}
	}
});

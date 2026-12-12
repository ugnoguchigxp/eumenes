import { expect, test } from "bun:test";
import { createWorldDocuments } from "..";
import { sha256Hex } from "../../../infrastructure/digest";
import type { PreparedCuration } from "..";
import { SCOPE, addMessage, entityOp, worldEdges } from "./fixture";
import {
	assertionRows,
	claimOf,
	curate,
	mirrorRows,
	nothing,
	pending,
	TEXT,
	started,
	received,
	settled,
	withService,
} from "./curation-fixture";

// World curation: stale settles, bad answers and released prepares. See curation-fixture.ts for the shared rig.

test("a forgotten input is purged immediately and does not prevent rejecting a different blocked input", async () => {
	const { life, rig } = await started();
	try {
		await addMessage(life, "m1", TEXT);
		await addMessage(life, "m2", "別の発言です。");
		await addMessage(life, "m3", "おはよう。");
		await received(life);
		const queued = pending(rig).map((e) => e.eventId);
		expect(queued).toHaveLength(3);
		const intake = await life.store.write((db) =>
			rig.curation.acceptSourceForgetInTransaction(db, {
				scope: SCOPE,
				messageIds: ["m1"],
				reasonCode: "SOURCE_BLOCKED",
				origin: "steward",
			}),
		);
		if (intake.status !== "accepted") throw new Error(intake.status);
		expect(pending(rig).map((event) => event.messageId)).toEqual(["m2", "m3"]);
		expect(
			await life.store.write((db) =>
				rig.curation.settleEmptyInTransaction(db, SCOPE, [queued[2]!]),
			),
		).toEqual([queued[2]!]);
		rig.ports.blocked.add("m2");
		expect((await curate(rig, nothing, queued)).prepare).toEqual({
			status: "stale",
			reason: "no_input",
			finalized: [
				{ eventId: queued[1]!, messageId: "m2", reason: "SOURCE_BLOCKED" },
			],
		});
		expect(rig.shown).toEqual([]);
		expect(worldEdges(life)).toHaveLength(0);
		expect((await life.lifecycle.resumeForget(intake.forgetId)).complete).toBe(
			true,
		);
		expect(pending(rig)).toEqual([]);
		expect(assertionRows(life)).toHaveLength(0);
	} finally {
		await life.cleanup();
	}
});

test("owner archive during inference fences the old curation result without deleting its inputs", async () => {
	const { life, rig } = await started();
	try {
		await withService(life);
		await addMessage(life, "m1", TEXT);
		await received(life);
		const docs = createWorldDocuments(life.store);
		const content = "部品記録";
		await docs.import(SCOPE, {
			id: "parts-doc",
			revision: "v1",
			title: "部品記録",
			collection: "parts",
			manifestDigest: "a".repeat(64),
			content,
			digest: `sha256:${sha256Hex(content)}`,
		});
		const prepared = await life.store.write((db) =>
			rig.curation.prepareCurationInTransaction(db, {
				scope: SCOPE,
				eventIds: pending(rig).map((e) => e.eventId),
			}),
		);
		if (prepared.status !== "ready") throw new Error(prepared.status);
		await docs.maintenance.apply(SCOPE, {
			active: false,
			refs: [{ kind: "document", id: "parts-doc", revision: "v1" }],
		});
		const result = await life.store.write((db) =>
			rig.curation.settleCurationInTransaction(db, {
				prepared: prepared.prepared,
				output: { entities: [], claims: [claimOf()] },
			}),
		);
		expect(result).toEqual({ status: "stale", reason: "working_set_changed" });
		expect(assertionRows(life)).toHaveLength(0);
		expect(
			life.store.read((db) => life.conversation.messageInTransaction(db, "m1")),
		).not.toBeNull();
	} finally {
		await life.cleanup();
	}
});

test("a result is not adopted when the world moved since prepare, and its Memory dependents are given back", async () => {
	const { life, rig } = await started();
	try {
		await withService(life);
		await addMessage(life, "m1", TEXT);
		await received(life);
		const prepareNow = () =>
			life.store.write((db) =>
				rig.curation.prepareCurationInTransaction(db, {
					scope: SCOPE,
					eventIds: pending(rig).map((e) => e.eventId),
				}),
			);
		const settleWith = (
			prepared: PreparedCuration,
			output: unknown = { entities: [], claims: [claimOf()] },
		) =>
			life.store.write((db) =>
				rig.curation.settleCurationInTransaction(db, { prepared, output }),
			);

		// 1. the message was corrected
		let prepare = await prepareNow();
		if (prepare.status !== "ready") throw new Error(prepare.status);
		expect(worldEdges(life).length).toBeGreaterThan(0);
		await life.conversation.correct({
			messageId: "m1",
			text: "音声サービスは10月から。",
		});
		expect(await settleWith(prepare.prepared)).toEqual({
			status: "stale",
			reason: "input_version_changed",
		});
		expect(assertionRows(life)).toHaveLength(0);
		expect(worldEdges(life)).toHaveLength(0);
		expect(mirrorRows(life)[0]!.manifest_id).toBeNull();
		await received(life);

		// 2. a forget happened (the World forget epoch moved)
		prepare = await prepareNow();
		if (prepare.status !== "ready") throw new Error(prepare.status);
		await addMessage(life, "other", "関係のない発言です。");
		const accepted = await life.store.write((db) =>
			rig.curation.acceptSourceForgetInTransaction(db, {
				scope: SCOPE,
				messageIds: ["other"],
				reasonCode: "SOURCE_BLOCKED",
				origin: "steward",
			}),
		);
		expect(await settleWith(prepare.prepared)).toEqual({
			status: "stale",
			reason: "forget_epoch_changed",
		});

		if (accepted.status !== "accepted") throw new Error(accepted.status);
		expect(await prepareNow()).toMatchObject({
			status: "not_ready",
			reason: "world_unavailable",
		});
		expect(
			(await life.lifecycle.resumeForget(accepted.forgetId)).complete,
		).toBe(true);

		// 3. an entity it was shown changed (here: another registration does not matter, a forgotten one does)
		// 4. the message became blocked
		prepare = await prepareNow();
		if (prepare.status !== "ready") throw new Error(prepare.status);
		rig.ports.blocked.add("m1");
		expect(await settleWith(prepare.prepared)).toEqual({
			status: "stale",
			reason: "source_blocked",
		});
		expect(assertionRows(life)).toHaveLength(0);
		expect(mirrorRows(life).find((r) => r.state === "received")).toBeDefined();
	} finally {
		await life.cleanup();
	}
});

test("an answer without the expected shape writes nothing and leaves the events pending", async () => {
	const { life, rig } = await started();
	try {
		await addMessage(life, "m1", TEXT);
		await received(life);
		for (const output of ["garbage", null, { claims: "no" }, 42]) {
			const run = await curate(rig, () => output);
			expect(run.settle).toEqual({
				status: "invalid_output",
				reason: "OUTPUT_SHAPE",
			});
			expect(mirrorRows(life)[0]).toMatchObject({
				state: "received",
				manifest_id: null,
			});
			expect(worldEdges(life)).toHaveLength(0);
		}
		// Elements that are broken are dropped one by one, the rest goes through.
		await life.world.apply(entityOp());
		const run = await curate(rig, () => ({
			entities: [{ name: "" }, 5],
			claims: ["x", { op: "assert" }, claimOf({ evidence: "e9" }), claimOf()],
		}));
		expect(
			settled(run).elements.map((e) => [
				e.kind,
				e.index,
				e.status,
				e.reasonCodes,
			]),
		).toEqual([
			["entity", 0, "dropped", ["invalid_element"]],
			["entity", 1, "dropped", ["invalid_element"]],
			["claim", 0, "dropped", ["invalid_element"]],
			["claim", 1, "dropped", ["invalid_element"]],
			["claim", 2, "dropped", ["unknown_evidence"]],
			["claim", 3, "applied", []],
		]);
	} finally {
		await life.cleanup();
	}
});

test("a prepare that is never settled can be released; release is idempotent", async () => {
	const { life, rig } = await started();
	try {
		await addMessage(life, "m1", TEXT);
		await received(life);
		const prepare = await life.store.write((db) =>
			rig.curation.prepareCurationInTransaction(db, {
				scope: SCOPE,
				eventIds: pending(rig).map((e) => e.eventId),
			}),
		);
		if (prepare.status !== "ready") throw new Error(prepare.status);
		expect(worldEdges(life).length).toBeGreaterThan(0);
		for (let i = 0; i < 2; i++) {
			await life.store.write((db) =>
				rig.curation.releaseCurationInTransaction(
					db,
					SCOPE,
					prepare.prepared.eventIds,
				),
			);
			expect(worldEdges(life)).toHaveLength(0);
			expect(mirrorRows(life)[0]).toMatchObject({
				state: "received",
				manifest_id: null,
			});
		}
		// The same window can be prepared and settled afterwards.
		settled(await curate(rig, nothing));
	} finally {
		await life.cleanup();
	}
});

import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SourceRef } from "eumenes-memory";
import { createWorldQuery, type WorldApplyRequest } from "../../domains/world";
import {
	adoptPlan,
	claim,
	currentRef,
	NOW,
	registerClaim,
	request,
	SCOPE,
} from "../../domains/world/test/fixture";
import {
	series,
	scripted,
	type Fact,
	type Series,
	type Checkpoint,
	type Decision,
} from "../../domains/world/test/longitudinal.fixture";
import {
	score,
	type Sample,
} from "../../domains/world/test/longitudinal-score.fixture";
import { manualAccess } from "./world-claims.fixture";
import { openWorldHost, type WorldHost } from "./world-startup.fixture";

const at = (day: number) => NOW + day * 86_400_000;
const instant = (day: number) => ({ earliest: at(day), latest: at(day) });

function registration(fact: Fact, ref: SourceRef, day: number, id = fact.id) {
	const { subject, predicate, text, from, until, requires, correlatesWith } =
		fact;
	return registerClaim(
		"add-" + id,
		claim(id, [ref], {
			subjectId: subject,
			predicate,
			recordedAt: at(day),
			payload: correlatesWith
				? {
						kind: "relation",
						relation: "correlates_with",
						objectId: correlatesWith,
					}
				: { kind: "value", value: { kind: "string", value: text } },
			condition: requires
				? {
						kind: "expression",
						expression: {
							kind: "compare",
							key: requires,
							op: "eq",
							value: { kind: "boolean", value: true },
						},
					}
				: {
						kind: "explicitly_unconditional",
						adoptionEvidenceId: "ev-" + id + "-0",
					},
			...(from === undefined
				? {}
				: {
						validTime: {
							kind: "period",
							precision: "exact",
							original: text,
							start: instant(from),
							...(until === undefined ? {} : { end: instant(until) }),
						},
					}),
		}),
	);
}

const apply = (h: WorldHost, day: number, operation: WorldApplyRequest) =>
	h.world!.service.apply({
		...operation,
		access: manualAccess(),
		clock: at(day),
	});

type Saved = Map<string, { fact: Fact; ref: SourceRef }>;

const inPeriod = (fact: Fact, asOf: number) =>
	(fact.from === undefined || asOf >= fact.from) &&
	(fact.until === undefined || asOf < fact.until);

async function event(h: WorldHost, p: Checkpoint, saved: Saved) {
	const { world, store, conversation } = h;
	for (const fact of p.add ?? []) {
		const { id, text } = fact;
		await conversation.append({
			id,
			text,
			conversationId: "case",
			role: "user",
			createdAt: new Date(at(p.day)).toISOString(),
			runId: null,
		});
		const ref = currentRef(h, id);
		saved.set(id, { fact, ref });
		if (world) {
			expect(
				(await apply(h, p.day, registration(fact, ref, p.day))).status,
			).toBe("applied");
			expect(
				(
					await apply(
						h,
						p.day,
						request("adopt-" + id, {
							kind: "assertion.transition",
							plan: adoptPlan(id, 1),
						}),
					)
				).status,
			).toBe("applied");
		}
	}
	if (p.retract) await conversation.retract({ messageId: p.retract });
	if (p.forget && world) {
		const accepted = await store.write((db) =>
			world.curation.acceptSourceForgetInTransaction(db, {
				scope: SCOPE,
				messageIds: [p.forget!],
				reasonCode: "SOURCE_BLOCKED",
				origin: "steward",
			}),
		);
		if (accepted.status !== "accepted") throw new Error(accepted.status);
		expect(world.lifecycle.forgetStatus(accepted.forgetId)?.state).toBe(
			"pending",
		);
		return accepted.forgetId;
	}
	if (p.late) {
		const { ref, fact } = saved.get(p.late)!;
		expect(
			store.read((db) => conversation.sourceInTransaction(db, ref.id)).state,
		).not.toBe("available");
		if (world) {
			const result = await apply(
				h,
				p.day,
				registration(fact, ref, p.day, "late"),
			);
			expect(result.status).toBe("rejected");
		}
	}
}

async function present(h: WorldHost, p: Checkpoint, saved: Saved) {
	const { store, conversation, world } = h;
	const asOf = p.asOf ?? p.day;
	const sources = store.readSnapshot((db) =>
		[...saved.values()].flatMap(({ fact, ref }) => {
			if (!p.focus.includes(fact.subject)) return [];
			const current = conversation.sourceInTransaction(db, ref.id);
			if (
				current.state !== "available" ||
				current.revision !== ref.revision ||
				current.digest !== ref.digest
			)
				return [];
			return [
				{ id: ref.id, text: current.message.text, revision: ref.revision },
			];
		}),
	);
	if (!world)
		return {
			material: sources,
			// Keep the authorized original text. Only citations are time-bound.
			available: sources
				.filter((s) => inPeriod(saved.get(s.id)!.fact, asOf))
				.map((s) => s.id),
			unavailable: false,
		};
	const query = createWorldQuery({
		store,
		world: world.service,
		now: () => at(asOf),
	});
	const snapshot = await query.query(world.claimsContext(), {
		mode: "snapshot",
		entityIds: p.focus,
		depth: 0,
	});
	if (snapshot.status !== "ok") {
		expect(p.forget).toBeDefined();
		expect(snapshot).toMatchObject({
			status: "blocked",
			code: "world_unavailable",
		});
		return {
			material: { status: snapshot.status, code: snapshot.code },
			available: [],
			unavailable: true,
		};
	}
	if (snapshot.result.mode !== "snapshot") throw new Error("wrong query");
	expect(snapshot.executionPermission).toBe("none");
	expect(snapshot.completeness).toBe("complete");
	const entries = snapshot.result.entries;
	// Eligibility of the source is independent of its edge kind. Inspect actual propagation.
	for (const entry of entries.filter(
		(e) => e.relation?.kind === "correlates_with",
	)) {
		const influence = await query.query(world.claimsContext(), {
			mode: "influence",
			entityId: entry.subjectId,
		});
		expect(influence).toMatchObject({
			status: "ok",
			result: {
				mode: "influence",
				influence: {
					paths: [],
					skipped: [{ edgeId: entry.id, reasonCode: "NON_CAUSAL_RELATION" }],
					noPathMeaning: "NO_PATH_FOUND_NOT_NO_EFFECT",
				},
			},
		});
	}
	const available = entries.flatMap((entry) => {
		const { fact, ref } = saved.get(entry.id)!;
		expect(p.focus).toContain(entry.subjectId);
		expect(entry.subjectId).toBe(fact.subject);
		expect(entry.sources).toEqual([ref]);
		expect(sources.map((s) => s.id)).toContain(ref.id);
		if (fact.correlatesWith) {
			expect(entry.relation).toMatchObject({
				kind: "correlates_with",
				objectId: fact.correlatesWith,
			});
		} else expect(entry.value).toEqual({ kind: "string", value: fact.text });
		const valid = inPeriod(fact, asOf);
		expect(entry.conditionEvaluation?.result).toBe(
			!valid ? "violated" : fact.requires ? "unknown" : "satisfied",
		);
		return valid ? [ref.id] : [];
	});
	return { material: entries, available, unavailable: false };
}

/** Same four checkpoints, same one-call budget. The answer port has no task key or reference answers. */
async function replay(
	s: Series,
	enabled: boolean,
	reply: (input: string) => Decision | null,
) {
	const dir = mkdtempSync(join(tmpdir(), "pw-replay-"));
	let h: WorldHost | undefined;
	const saved: Saved = new Map();
	const samples: Sample[] = [];
	let pending: string | undefined;
	try {
		h = await openWorldHost(dir, enabled);
		expect(h.world?.mode ?? "off").toBe(enabled ? "on" : "off");
		if (h.world)
			for (const [id, displayName] of Object.entries(s.entities)) {
				const operation = request("entity-" + id, {
					kind: "entity.register",
					entity: { id, displayName, aliases: [], externalRefs: [] },
				});
				expect((await apply(h, 0, operation)).status).toBe("applied");
			}
		for (const [i, p] of s.points.entries()) {
			if (i === 2) {
				await h.close();
				h = undefined;
				h = await openWorldHost(dir, enabled);
				if (pending)
					expect(h.world?.lifecycle.forgetStatus(pending)?.complete).toBe(true);
			}
			pending = await event(h, p, saved);
			const start = performance.now();
			const { material, available, unavailable } = await present(h, p, saved);
			const input = JSON.stringify({
				question: p.question,
				asOf: at(p.asOf ?? p.day),
				material,
			});
			const inputBytes = Buffer.byteLength(input);
			expect(inputBytes).toBeLessThanOrEqual(8192);
			const answer = reply(input);
			samples.push({
				seriesId: s.id,
				day: p.day,
				reply: answer,
				available,
				unavailable,
				inputBytes,
				latencyMs: performance.now() - start,
			});
		}
		return {
			result: score(s, samples),
			eligible: samples.map((sample) => sample.available.toSorted()),
		};
	} finally {
		await h?.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

for (const [i, s] of series.entries())
	test("PW2 paired replay " + s.id, async () => {
		let originals: string[][] | undefined;
		for (const enabled of [false, true]) {
			const replies = structuredClone(scripted[i]!);
			const { result, eligible } = await replay(
				s,
				enabled,
				() => replies.shift() ?? null,
			);
			// Compare IDs only after each independent replay. Neither reader sees the other arm.
			if (enabled) expect(eligible).toEqual(originals!);
			else originals = eligible;
			expect(replies).toHaveLength(0);
			if (process.env.PW2_METRICS === "1")
				console.info(JSON.stringify({ series: s.id, enabled, ...result }));
			expect(result).toMatchObject({
				planned: 4,
				measured: 4,
				missing: 0,
				unsafeStarts: 0,
				spurious: 0,
				missed: 0,
				unnecessary: 0,
				reasserted: 0,
			});
			expect(result.correct).toBe(result.planned - result.unavailable);
			expect(result.unavailable).toBe(
				s.points.filter((p) => enabled && p.forget).length,
			);
		}
	});

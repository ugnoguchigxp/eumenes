import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DiscoveryContext } from "eumenes-agency/agenda";
import {
	curiosityStorage,
	discoveryJournal,
	discoveryScope,
	interestRecords,
	isAgendaSnapshot,
} from "../../domains/dialogue";
import {
	createConversationSourceAdapter,
	createWorldService,
} from "../../domains/world";
import { waitFor } from "../../infrastructure/wait-for";
import {
	ACCESS,
	TEST_CURSOR_SECRET,
	adoptPlan,
	claim,
	currentRef,
	entityOp,
	memoryPolicyRevision,
	registerClaim,
	request,
} from "../../domains/world/test/fixture";
import { agendaFixture } from "./always-on.fixture";
import { noteFromResult } from "./always-on-memory";
import { discovery } from "./curiosity-knowledge.fixture";
import { targetOf } from "./curiosity-material";
import { createServerCuriosity } from "./curiosity-server";
import { createIdleWatch } from "./registered-goals";

const queuePredicate = "World Model の記録: queue_ms";
const revisedReason = "待ち行列の実測が出たので、まずそこを比較する";

function discoveryFor(context: DiscoveryContext, inputs: DiscoveryContext[]) {
	inputs.push(context);
	const work = context.observations.find(
		(item) => item.kind === "採用済みの作業結果",
	)!;
	const seen = context.knowledge.find(
		(item) => item.target.predicate === queuePredicate,
	);
	const method = context.methods.find((item) =>
		item.target.predicate.endsWith("response_ms"),
	);
	const original = method?.target ?? context.knowledge[0]!.target;
	const fresh = context.observations.find((item) => item.fresh)!;
	const plan = discovery(work.ref, targetOf(original));
	plan.evidenceRefs = [...new Set([work.ref, fresh.ref])];

	if (seen) {
		// Feedback from the newly available World evidence changes the standing interest.
		expect(seen.answers).toEqual([{ kind: "number", value: 320, unit: "ms" }]);
		const interest = context.interests[0]!;
		plan.question = null;
		plan.reason = revisedReason;
		plan.interest = {
			...plan.interest!,
			topic: interest.topic,
			existing: { id: interest.id, revision: interest.revision },
			status: "active",
		};
	} else if (method && !context.knowledge.length) {
		plan.question!.methodRefs = [method.ref];
		plan.interest!.topic = "音声サービスの遅延";
	} else {
		plan.question!.target = { ...original, predicate: queuePredicate };
		plan.question!.gap = "explanation";
		plan.question!.needed = "独立した待ち行列の計測";
		plan.interest = null;
	}
	return plan;
}

type Fixture = Awaited<ReturnType<typeof agendaFixture>>;
async function storeWorkResult(f: Fixture) {
	await f.h.store.write((db) => {
		const record = f.port
			.recordsInTransaction(db)
			.find((entry) => entry.conversationId === "ao")!;
		const snapshot = record.snapshot;
		if (!isAgendaSnapshot(snapshot)) throw Error("missing agenda checkpoint");
		const { sources, complete } =
			f.h.memory!.referenceInputs.captureInTransaction(db, {
				messageIds: ["original-request"],
			});
		expect(complete).toBe(true);
		const note = noteFromResult({
			id: "finished-verification",
			ticket: {
				id: "completed-work",
				itemId: "assignment",
				agentTicketId: "assignment-attempt",
				revisionId: "fixture-verification",
				question: "音声サービスの応答を検証",
				at: f.now,
				refs: ["original-request"],
				inputs: [...sources],
				assignment: true,
			},
			summary: JSON.stringify({
				summary: "音声サービスだけ前回より応答開始が遅くなった",
			}),
			at: f.now,
		})!;
		expect(
			f.port.saveInTransaction(
				db,
				{
					...record,
					snapshot: {
						...snapshot,
						revision: snapshot.revision + 1,
						notes: [note],
					},
					sourceRefs: sources,
				},
				f.now,
			),
		).toBe(true);
	});
}

test.skipIf(
	!existsSync(join(import.meta.dir, "../../../node_modules/eumenes-curiosity")),
)(
	"an adopted work result prompts a World check, an unknown persists and later World evidence changes the agent's view",
	async () => {
		const inputs: DiscoveryContext[] = [];
		const f = await agendaFixture({
			goals: {},
			harness: {
				inferenceOptions: {
					cloudAgents: {
						async run(call) {
							expect(call.outputSchema).toBeDefined();
							expect(call.nativeWebSearch).toBeUndefined();
							expect(call.messages[0]?.content).toContain(
								"自分で確かめたい問い",
							);
							const context = JSON.parse(call.messages.at(-1)!.content);
							return { text: JSON.stringify(discoveryFor(context, inputs)) };
						},
					},
				},
			},
		});
		try {
			const { h } = f;
			await f.start();
			await f.user("original-request", "ao", "音声サービスの応答を確かめて");
			await f.user("baseline-evidence", "ao", "記録A: 応答開始は742 ms");
			await f.user("independent-evidence", "ao", "記録B: 待ち行列は320 ms");
			await f.user("replacement-evidence", "ao", "記録C: 待ち行列は329 ms");
			await f.host.close();
			await storeWorkResult(f);
			const world = createWorldService({
				store: h.store,
				policyRevision: memoryPolicyRevision,
				sources: [
					createConversationSourceAdapter(h.conversation, {
						allowedPurposes: [ACCESS.purpose, "dialogue.read"],
						cursorSecret: TEST_CURSOR_SECRET,
					}),
				],
			});
			await world.markInitialSyncComplete();
			await world.setEnabled(true);
			const at = Date.now();
			const applyWorld = async (change: ReturnType<typeof entityOp>) =>
				expect(await world.apply({ ...change, clock: at })).toMatchObject({
					status: "applied",
				});
			async function publish(
				id: string,
				predicate: string,
				sourceId: string,
				value: number,
			) {
				const term = claim(id, [currentRef(h, sourceId)], {
					predicate,
					payload: {
						kind: "value",
						value: { kind: "number", value, unit: "ms" },
					},
					condition: {
						kind: "explicitly_unconditional",
						adoptionEvidenceId: `ev-${id}-0`,
					},
					recordedAt: at,
				});
				await applyWorld(registerClaim("register-" + id, term));
				await applyWorld(
					request("adopt-" + id, {
						kind: "assertion.transition",
						plan: adoptPlan(id, 1),
					}),
				);
			}
			await applyWorld(entityOp());
			await publish("baseline", "response_ms", "baseline-evidence", 742);

			const settings = h.settings.get();
			const connectionId = crypto.randomUUID();
			const resourceId = crypto.randomUUID();
			settings.connections.push({
				id: connectionId,
				name: "Fixture",
				kind: "codex-sdk",
				baseUrl: "https://example.invalid/v1",
				enabled: true,
				epoch: 0,
				envRef: null,
			});
			settings.resources.push({
				id: resourceId,
				connectionId,
				purpose: "llm",
				model: "fixture-model",
				contextWindow: 100000,
				voice: null,
			});
			settings.routes.llm = {
				...settings.routes.llm,
				fallbackId: resourceId,
				mode: "cloud-only",
				cloudAllowed: true,
			};
			settings.agency.initiative = {
				automaticReports: false,
				memoryChanges: true,
				goalInitiative: true,
				curiosity: "local",
				experience: true,
				cloudInference: true,
				timeZone: "Asia/Tokyo",
				dailyCostLimit: 0,
				runCostLimit: 0,
			};
			await h.settings.apply({
				settings,
				requestId: crypto.randomUUID(),
				expectedRevision: settings.revision,
				keys: [],
			});
			const start = () =>
				createServerCuriosity({
					...h,
					memory: h.memory!,
					continuity: f.deps.continuity,
					host: f.deps,
					goals: f.goalStore!,
					idle: createIdleWatch(undefined),
					active: () => false,
					onSpeechStart: () => () => {},
					world: { service: world, claimsContext: () => ACCESS },
				})!.connect(() => "clear");
			const node = (name: string) =>
				h.store.read((db) =>
					curiosityStorage
						.previous(db, discoveryScope())
						?.nodes.find((n) => n.target.predicate === name),
				);
			let worker = start();
			let unsubscribe: (() => void) | undefined;
			try {
				await worker.step();
				expect(inputs[0]?.observations.map(({ kind }) => kind)).toEqual([
					"採用済みの作業結果",
				]);
				expect(inputs[0]?.knowledge).toEqual([]);
				const descriptions = [
					...(inputs[0]?.observations.map((item) => item.text) ?? []),
					...(inputs[0]?.methods.map((item) => item.description) ?? []),
				];
				expect(descriptions.join("\n")).not.toContain("742");
				expect(node("World Model の記録: response_ms")?.answers).toEqual([
					{ kind: "number", value: 742, unit: "ms" },
				]);
				await worker.step();
				expect(node(queuePredicate)).toMatchObject({
					status: "open",
					answers: [],
				});
				const unknown = node(queuePredicate)!.id;
				expect(
					h.store
						.read(discoveryJournal)
						.questions.find(({ id }) => id === unknown)?.needed,
				).toBe("独立した待ち行列の計測");
				worker.close();
				worker = start();
				let failed: unknown;
				unsubscribe = worker.subscribe(() => {
					void worker.step().catch((error: unknown) => {
						failed = error;
					});
				});
				await publish("queue", "queue_ms", "independent-evidence", 320);
				await waitFor(
					() => {
						if (failed) throw failed;
						return (
							h.store.read(interestRecords)[0]?.interest.reason ===
							revisedReason
						);
					},
					{ timeout: 2_000 },
				);
				expect(node(queuePredicate)).toMatchObject({
					id: unknown,
					status: "settled",
					answers: [{ kind: "number", value: 320, unit: "ms" }],
				});
				unsubscribe();
				unsubscribe = undefined;
				expect(inputs).toHaveLength(3);
				expect(
					h.conversation.get("ao").messages.map((message) => message.id),
				).toEqual([
					"original-request",
					"baseline-evidence",
					"independent-evidence",
					"replacement-evidence",
				]);
				await h.conversation.retract({ messageId: "independent-evidence" });
				await worker.step();
				const reopened = h.store.read(discoveryJournal);
				expect(reopened.questions.find((q) => q.id === unknown)?.needed).toBe(
					"独立した待ち行列の計測",
				);
				expect(reopened.proofs?.some((p) => p.question === unknown)).toBe(
					false,
				);
				await publish(
					"queue-corrected",
					"queue_ms",
					"replacement-evidence",
					329,
				);
				await worker.step();
				expect(node(queuePredicate)).toMatchObject({
					id: unknown,
					status: "settled",
					answers: [{ kind: "number", value: 329, unit: "ms" }],
				});
				expect(inputs).toHaveLength(3);
			} finally {
				unsubscribe?.();
				worker.close();
			}
		} finally {
			await f.close();
		}
	},
	15_000,
);

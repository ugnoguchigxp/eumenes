import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DiscoveryContext } from "eumenes-agency/agenda";
import { discoveryJournal, setInitiativeControl } from "../../domains/dialogue";
import { saveItem } from "../../domains/memory/test/memory.fixture";
import { agendaFixture, replyWith } from "./always-on.fixture";
import { discovery } from "./curiosity-knowledge.fixture";
import { targetOf } from "./curiosity-material";
import { createServerCuriosity } from "./curiosity-server";
import { createIdleWatch } from "./registered-goals";

const experience = "曇天の運河沿いで静かになれる条件を知りたい";

test.skipIf(
	!existsSync(join(import.meta.dir, "../../../node_modules/eumenes-curiosity")),
)(
	"the cloud reply uses saved experience immediately after restart and only while permitted",
	async () => {
		const cloud: DiscoveryContext[] = [];
		const f = await agendaFixture({
			goals: {},
			harness: {
				inferenceOptions: {
					cloudAgents: {
						async run(call) {
							const input: DiscoveryContext = JSON.parse(
								call.messages.at(-1)!.content,
							);
							cloud.push(input);
							expect(call.outputSchema).toBeDefined();
							expect(call.nativeWebSearch).toBeUndefined();
							const fresh = input.observations.find((o) => o.fresh)!;
							const plan = discovery(
								fresh.ref,
								targetOf(input.methods[0]!.target),
							);
							plan.question!.methodRefs = [];
							plan.interest!.topic = "運河沿い";
							plan.reason = experience;
							return { text: JSON.stringify(plan) };
						},
					},
				},
			},
		});
		try {
			await f.start();
			const { h } = f;
			const quote = "曇った日は運河沿いで静かに過ごした";
			await f.user("walk", "ao", "覚え書き。 " + quote + "。");
			await f.assistant("past-answer", "そうなんですね。");
			await saveItem(h.store, h.memory!, {
				conversationId: "ao",
				messageId: "walk",
				quote,
				kind: "preference",
				semanticKey: "route",
				text: "運河沿いを好む",
			});
			const apply = async (value: ReturnType<typeof h.settings.get>) =>
				h.settings.apply({
					settings: value,
					requestId: crypto.randomUUID(),
					expectedRevision: value.revision,
					keys: [],
				});
			const value = h.settings.get();
			const connectionId = crypto.randomUUID();
			const resourceId = crypto.randomUUID();
			value.connections.push({
				id: connectionId,
				name: "Fixture",
				kind: "codex-sdk",
				baseUrl: "https://example.invalid/v1",
				enabled: true,
				epoch: 0,
				envRef: null,
			});
			value.resources.push({
				id: resourceId,
				connectionId,
				purpose: "llm",
				model: "fixture-model",
				contextWindow: 100000,
				voice: null,
			});
			value.routes.llm = {
				...value.routes.llm,
				fallbackId: resourceId,
				mode: "cloud-only",
				cloudAllowed: true,
			};
			value.agency.initiative = {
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
			await apply(value);
			const makeDrive = (active: boolean) =>
				createServerCuriosity({
					...h,
					memory: h.memory!,
					continuity: f.deps.continuity,
					goals: f.goalStore!,
					idle: createIdleWatch(undefined),
					active: () => active,
					onSpeechStart: () => () => {},
				})!;
			const worker = makeDrive(false).connect(() => "clear");
			try {
				await worker.step();
			} finally {
				worker.close();
			}
			expect(cloud).toHaveLength(1);
			expect(cloud[0]!.observations).toEqual([
				expect.objectContaining({ text: "運河沿いを好む" }),
			]);
			expect(JSON.stringify(cloud)).not.toContain(quote);
			const saved = h.store.read(discoveryJournal);
			expect(saved.questions).toHaveLength(1);
			// Recreate the drive and hold background work through the first reply.
			Object.assign(f.deps, { curiosity: makeDrive(true) });
			await f.restart();
			await f.host.attend("ao");
			const ask = async (id: string) => {
				await f.user(id, "ao", "運河沿いを歩く日はどうしよう");
				return JSON.stringify(
					(
						await replyWith(f, [], {
							runId: id,
							messageIds: [id],
							intake: { completed: () => false, offeredNotes: () => {} },
						})
					).seen,
				);
			};
			expect(await ask("before-stop")).toContain(experience);
			const revoked = h.settings.get();
			delete revoked.agency.initiative!.cloudInference;
			await apply(revoked);
			expect(await ask("after-revocation")).not.toContain(experience);
			const granted = h.settings.get();
			granted.agency.initiative!.cloudInference = true;
			await apply(granted);
			expect(await ask("after-renewal")).toContain(experience);
			await h.store.write((db) =>
				setInitiativeControl(db, Date.now(), {
					target: { scope: "conversation", id: "ao" },
					kind: "experience",
					action: { type: "stop", untilMs: null },
					operationId: crypto.randomUUID(),
					expectedRevision: 0,
				}),
			);
			expect(await ask("after-stop")).not.toContain(experience);
			expect(cloud).toHaveLength(1);
			expect(h.store.read(discoveryJournal)).toEqual(saved);
		} finally {
			await f.close();
		}
	},
);

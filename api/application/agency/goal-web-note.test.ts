import { expect, test } from "bun:test";
import { goalStepSchema } from "eumenes-agency/agenda";
import { createGoalStore } from "eumenes-agency/agenda/runtime";
import { createCapabilities } from "../../domains/capabilities";
import { createGoalsService } from "../../domains/goals";
import { fixture } from "../../domains/web-note/test/web-note.fixture";
import { waitFor } from "../../infrastructure/wait-for";
import { offlineBundleHost } from "../toolchain/toolchain-adapters";
import { createGoalPolicyConfiguration } from "./goal-policy-configuration";
import { createGoalProgress } from "./goal-progress";
import { createGoalWebNote } from "./goal-web-note";
import { createGoalWorkspaceRegistry } from "./goal-workspaces";

test.each([true, false])(
	"an automatic registered goal runs Web Note and gets the cited result without a question, metered=%s",
	async (metered) => {
		const f = await fixture();
		const access = { principal: "owner", scopeKeys: ["work"] };
		const goals = createGoalStore(f.store, createGoalsService());
		const capabilities = createCapabilities(f.store, new Set(["web-note"]), {
			bundleHost: offlineBundleHost,
		});
		const enabled = () => true;
		const sourcesCurrent = () => true;
		const research = createGoalWebNote({
			goals,
			capabilities,
			enabled,
			sourcesCurrent,
			webNote: f.service,
			notify(db, row, observation) {
				progress.notifyWorkInTransaction(db, row, observation);
			},
		});
		const reconcileConfiguration = createGoalPolicyConfiguration({
			goals,
			workspaces: createGoalWorkspaceRegistry(undefined),
			binding: () => null,
			available: () => false,
			webPolicy: research.readPolicy,
		});
		const progress = createGoalProgress({
			store: f.store,
			queue: f.queue,
			goals,
			enabled,
			sourcesCurrent,
			reconcileConfiguration,
			nowMs: f.now,
			workMode: () => "automatic",
			...(metered && {
				actionLimits: () => ({
					timeZone: "Asia/Tokyo",
					durationMs: 1_800_000,
					maxDurationMs: 1_800_000,
					dailyLimit: 1,
					readDailyLimit: 10,
					maxConcurrent: 1,
					dailyCostLimit: 0,
					runCostLimit: 0,
				}),
			}),
			owners: research.owners,
			llm: () => ({
				async complete() {
					throw new Error("fixture_llm_unused");
				},
			}),
			surface: (db, _row, permit) => ({
				capabilities: research.capabilities(db, permit),
				watches: [],
				checks: [],
				verifyAfter: research.verifyAfter,
			}),
			async deliberate({ snapshot: { context, capabilities } }) {
				if (context.attempts.length)
					return { kind: "pause", reason: "fixture_work_observed" };
				const worker = capabilities.find(
					({ ref }) => ref === "web-note:research",
				);
				expect(worker).toBeDefined();
				return {
					kind: "step",
					planned: null,
					step: goalStepSchema.parse({
						contextId: context.contextId,
						progressVersion: context.progressVersion,
						criterionIds: ["root"],
						kind: "act",
						review: null,
						capabilityRef: worker!.ref,
						evidenceRefs: [],
						reason: "公開情報を調べる",
						request: f.request,
						expectedObservation: "出典付きの調査結果",
					}),
				};
			},
		});
		try {
			await f.store.write((db) => {
				const goal = goals.registerInTransaction(
					db,
					access,
					1,
					{
						scopeKey: "work",
						desiredState: f.request,
						priority: 50,
						operationKey: "origin",
						source: {
							namespace: "conversation",
							kind: "message",
							id: "origin",
						},
					},
					{
						mode: "goal",
						sourceRef: "origin",
						startedAt: f.now(),
						deliveryConversationId: null,
					},
				);
				const row = goals.progressInTransaction(db, access, {
					principal: access.principal,
					goalId: goal.id,
					goalRevision: goal.revision,
				})!;
				progress.submitInTransaction(db, reconcileConfiguration(db, row));
			});
			f.run();
			const state = () =>
				f.store.read((db) => {
					const row = goals.progressRowsInTransaction(db)[0]!;
					const attempts = goals.goalAttemptsInTransaction(db, access, row);
					const ref = attempts[0]?.ownerWorkId;
					return {
						row,
						attempts,
						note: ref ? research.readInTransaction(db, ref) : null,
					};
				});
			await waitFor(() => state().note !== null);
			const { row, attempts, note } = state();
			expect(f.calls).toHaveLength(1);
			expect(attempts).toHaveLength(1);
			expect(attempts[0]).toMatchObject({
				owner: "web-note",
				outcome: "succeeded",
			});
			expect(row.state.questions).toEqual([]);
			expect(note?.sources).toHaveLength(2);
		} finally {
			progress.close();
			await f.close();
		}
	},
);

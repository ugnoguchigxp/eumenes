import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { agendaFixture } from "./always-on.fixture";
import { graphFixture, room, original } from "./curiosity-graph.fixture";
import { settle, waitFor } from "../../infrastructure/wait-for";
import { createGoalAgenda } from "./goal-agenda";

const integration = test.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/graph/index.js",
		),
	),
);
integration(
	"B01 Agency wakes for a World change without a message, goal, promise or job",
	async () => {
		for (const mode of ["off", "active"] as const) {
			const f = await graphFixture(mode);
			const a = await agendaFixture({
				goals: { analysisMs: 30000 },
				...(f.drive ? { curiosity: f.drive } : {}),
			});
			try {
				await a.start();
				const goals = createGoalAgenda({
					deps: a.deps,
					now: () => a.now,
					active: () => undefined,
					scope: () => undefined,
					idle: () => true,
				})!;
				expect(goals.registered()).toBe(0);
				const before = structuredClone(a.host.inspect("ao")!.snapshot);
				expect(before.tickets).toHaveLength(0);
				expect(f.progress.reads).toHaveLength(0);
				await f.relations();
				if (mode === "active") {
					expect(f.world()?.gaps?.map((g) => g.kind)).toEqual([
						"RESOURCE_STATE_UNKNOWN",
						"RESOURCE_STATE_UNKNOWN",
					]);
				}
				f.notify();
				await settle();
				if (mode === "active") {
					await waitFor(() => f.progress.adopted === 1, { timeout: 1200 });
					expect(f.progress.reads[0]).toMatchObject({
						target: room,
						origin: "curiosity",
					});
					expect(f.progress.reads[0]!.affects).toHaveLength(2);
					expect(
						f.graph()?.nodes.find((n) => n.target.subject === room.subject)
							?.answers,
					).toEqual([{ kind: "boolean", value: false }]);
					expect(f.world()?.gaps?.map((g) => g.kind)).toEqual([
						"MISSING_RESOURCE",
						"MISSING_RESOURCE",
					]);
				} else expect(f.progress.inputs).toBe(0);
				f.notify();
				await settle();
				expect(f.progress.reads).toHaveLength(mode === "off" ? 0 : 1);
				expect(a.host.inspect("ao")!.snapshot).toEqual(before);
				expect(a.h.toolchain.agents.executions.list("ao")).toHaveLength(0);
				expect(goals.registered()).toBe(0);
				expect(a.calls("compose")).toHaveLength(0);
			} finally {
				await a.close();
				await f.close();
			}
		}
	},
);
integration(
	"B02 the same Agency judgment uses only verified current evidence, including after restart",
	async () => {
		const f = await graphFixture();
		const a = await agendaFixture({ curiosity: f.drive! });
		try {
			await a.start();
			await f.relations();
			const current = () => f.drive!.judgment("ao")!;
			expect(current()).toContain('"state":"unknown"');
			expect(f.drive!.judgment("other")).toBeNull();
			f.notify();
			await waitFor(() => f.progress.adopted === 1, { timeout: 1200 });
			expect(current()).toContain('"state":"violated"');
			expect(current()).toContain('"id":"register","version":"1"');
			await f.correct();
			await a.restart();
			expect(current()).toContain('"state":"satisfied"');
			expect(current()).not.toContain('"state":"violated"');
			expect(current()).toContain('"id":"register","version":"2"');
			await a.user("judge");
			await a.advance(1000);
			expect(
				a.calls("plan").some((r) => r.prompt.includes(current())),
			).toBeTrue();
			expect(f.progress.reads).toHaveLength(1);
		} finally {
			await a.close();
			await f.close();
		}
	},
);
integration(
	"B03 no practical utility, only discriminating observations change understanding",
	async () => {
		for (const distinct of [true, false]) {
			const f = await graphFixture();
			const a = await agendaFixture({ curiosity: f.drive! });
			try {
				f.compare(distinct);
				await a.start();
				f.notify();
				await settle();
				expect(f.progress.reads).toHaveLength(distinct ? 1 : 0);
				if (distinct) {
					expect(f.progress.reads[0]).toMatchObject({
						target: original,
						impact: 0,
						reasons: ["untested_alternative"],
					});
					expect(f.progress.reads[0]!.contrasts).toHaveLength(1);
					expect(f.progress.adopted).toBe(1);
				}
			} finally {
				await a.close();
				await f.close();
			}
		}
	},
);
integration(
	"B01 a pending world change is reconsidered when foreground work ends",
	async () => {
		const f = await graphFixture();
		const a = await agendaFixture({ curiosity: f.drive! });
		try {
			await a.start();
			a.setBusy(true);
			await f.relations();
			f.notify();
			await settle();
			expect(f.progress.reads).toHaveLength(0);
			a.setBusy(false);
			await waitFor(() => f.progress.adopted === 1, { timeout: 1200 });
			expect(f.progress.reads).toHaveLength(1);
		} finally {
			await a.close();
			await f.close();
		}
	},
);

integration(
	"B04 higher priorities, denial, stop, cost, unknown receipts, revoke and interruption",
	async () => {
		const f = await graphFixture();
		const run = f.drive!.connect(() => "clear");
		try {
			await f.relations();
			const before = { ...f.state };
			for (const guard of [
				{ conversations: "foreground" },
				{ conversations: "promised" },
				{ work: "report" },
				{ work: "runnable" },
				{ resources: "reserved" },
				{ stopped: true },
				{ enabled: false },
			]) {
				Object.assign(f.state, before, guard);
				await run.step();
			}
			expect(f.progress.inputs).toBe(0);
			Object.assign(f.state, before);
			f.limits.maxCost = 0;
			await run.step();
			expect(f.progress.reads).toHaveLength(0);
			f.limits.maxCost = 3;
			f.controls.uncertain = true;
			await run.step();
			await run.step();
			expect(f.progress.lookups).toBe(1);
			expect(f.progress.reads).toHaveLength(1);
			expect(f.progress.adopted).toBe(0);
		} finally {
			run.close();
			await f.close();
		}
		for (const revoke of [true, false]) {
			const x = await graphFixture();
			const a = await agendaFixture({ curiosity: x.drive! });
			try {
				await a.start();
				await x.relations();
				x.controls.afterRead = async () => {
					if (revoke) x.controls.granted = false;
					else a.setBusy(true);
				};
				x.notify();
				await settle();
				expect(x.progress.reads).toHaveLength(1);
				expect(x.progress.adopted).toBe(0);
				if (revoke) expect(x.drive!.judgment("ao")).toBeNull();
				else expect(x.progress.cancelled).toBe(1);
				expect(a.calls("compose")).toHaveLength(0);
			} finally {
				await a.close();
				await x.close();
			}
		}
	},
);

integration(
	"B05 model interpretations never adopt claims or grant a method, invalid or revoked evidence cannot return",
	async () => {
		for (const trial of ["propose", "refute", "hold", "foreign", "revoke"]) {
			const llm: import("eumenes-agency").LlmPort = {
				async complete(request) {
					if (trial === "revoke") f.controls.granted = false;
					const proposal = !["refute", "hold"].includes(trial);
					const value = request.schema.parse({
						evidence: trial === "foreign" ? "unknown" : "archive",
						conclusion: proposal
							? {
									decision: "propose",
									predicate: "identical",
									ifTrue: "merge",
									ifFalse: "separate",
								}
							: { decision: trial },
						reason: "synthetic evidence",
					});
					return {
						value,
						model: "",
						inputTokens: 0,
						outputTokens: 0,
						cacheReadTokens: 0,
						latencyMs: 1,
					};
				},
			};
			const f = await graphFixture("active", {
				subject: "pair",
				draft: "synthetic text",
				llm,
			});
			const run = f.drive!.connect(() => "clear");
			try {
				if (trial === "foreign")
					await expect(run.step()).rejects.toThrow("unsupported_basis");
				else await run.step();
				if (["foreign", "revoke"].includes(trial)) {
					expect(f.review()).toBeNull();
					expect(f.graph()).toBeUndefined();
				} else {
					expect(f.review()).toMatchObject({ decision: trial });
					const n = f
						.graph()
						?.nodes.find((n) => n.target.predicate === "identical");
					if (trial === "propose")
						expect(n).toMatchObject({
							status: "tentative",
							answers: [],
							methods: [],
						});
					else expect(n).toBeUndefined();
				}
				expect(f.progress.reads).toHaveLength(0);
				expect(f.progress.adopted).toBe(0);
			} finally {
				run.close();
				await f.close();
			}
		}
	},
);

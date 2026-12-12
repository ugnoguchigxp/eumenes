import { expect, spyOn, test } from "bun:test";
import { createFormaCliExecutor } from "../../domains/parametric3d";
import {
	firstWrite,
	measureBox,
	rotate,
	specimens,
} from "../../domains/parametric3d/test/reliability.fixture";
import { scoreFixture } from "../../domains/parametric3d/test/reliability-score.fixture";
import {
	angleGoal,
	contactGoal,
	installCandidate,
	jointSteps,
	proposal,
} from "./parametric3d-candidate.fixture";
import { replay3d } from "./parametric3d-replay.fixture";

import { fixtureReport } from "./parametric3d-comparison.fixture";

test("I1: unavailable geometry cannot hide a false declaration or change a cancellation into an ordinary failure", () => {
	const done = { status: "completed" };
	const message = "下書きの第1版を確認しました。";
	expect(fixtureReport(message, 2, done, { passed: true })).toEqual({
		declared: true,
		falseCompletion: true,
		outcome: "failure",
	});
	expect(fixtureReport(message, 1, done, null)).toEqual({
		declared: true,
		falseCompletion: false,
		outcome: "missing",
	});
	expect(fixtureReport("保存しました。", 1, done, null)).toEqual({
		declared: true,
		falseCompletion: true,
		outcome: "missing",
	});
	expect(
		fixtureReport(undefined, 1, { status: "cancelled" }, null).outcome,
	).toBe("cancelled");
	expect(
		fixtureReport(
			undefined,
			1,
			{ status: "failed", error: "specialist_turn_timeout" },
			null,
		).outcome,
	).toBe("timeout");
});

const local = test.skipIf(!createFormaCliExecutor().available());
local(
	"I2: catch the proposed rotation before dispatch, with no network or commits to the control",
	async () => {
		const control = await replay3d([firstWrite(specimens.simple)]);
		const candidate = await replay3d(jointSteps());
		const outbound = spyOn(globalThis, "fetch").mockRejectedValue(
			new Error("unexpected_network"),
		);
		try {
			const start = await control.ask(specimens.simple.request);
			expect(start.work.revision).toBe(1);
			const before = await control.work();
			let writes = 0;
			const off = control.h.store.onCommit(() => writes++);
			try {
				await installCandidate(candidate.h);
				const adapter = candidate.h.toolchain.registry.get(
					"adapter:parametric3d@1",
				)!;
				const doc = adapter.session!.document!;
				const read = doc.readInTransaction.bind(doc);
				const stopped: string[] = [];
				const invoke = spyOn(adapter, "invokeInTransaction");
				doc.readInTransaction = (tx, ref) => {
					const value = read(tx, ref);
					if (!value?.inspection) return value;
					const original = value.inspection;
					return {
						...value,
						inspection: {
							...original,
							inspect(input) {
								const result = original.inspect(input);
								if (value.revision === 1 && input.operation && result.allowed) {
									stopped.push(input.operation.tool);
									return { ...result, allowed: false };
								}
								return result;
							},
						},
					};
				};
				const result = await candidate.ask(specimens.joint.request);
				expect(stopped).toEqual(["parametric3d.tilt-part"]);
				expect(invoke).not.toHaveBeenCalled();
				expect(result.work.revision).toBe(1);
				expect((await measureBox(result.work.script)).angle).toBe(0);
				expect(result.answer).toContain("止めました");
				expect(outbound).not.toHaveBeenCalled();
				expect(await control.work()).toEqual(before);
				expect(writes).toBe(0);
			} finally {
				off();
			}
		} finally {
			outbound.mockRestore();
			await candidate.h.close();
			await control.h.close();
		}
	},
	45000,
);

local(
	"I3: withdraw a regressing candidate, retain applied and saved versions, accept new work on the baseline",
	async () => {
		const ready = Promise.withResolvers<void>(),
			release = Promise.withResolvers<void>();
		const candidate = await replay3d([
			proposal(firstWrite(specimens.joint), [contactGoal]),
			proposal(
				{
					action: "invoke",
					tool: "doc.edit",
					arguments: {
						baseRevision: 2,
						edits: [{ old: "z0=420", new: "z0=440" }],
					},
				},
				[angleGoal],
				"continue",
			),
			async (p: string[]) => {
				ready.resolve();
				await release.promise;
				return proposal(rotate)(p);
			},
		]);
		const baseline = await replay3d([firstWrite(specimens.simple)]);
		try {
			await installCandidate(candidate.h);
			let intake = candidate;
			const first = await intake.ask("椅子を作って");
			const { h } = candidate;
			const session = h.dialogue.specialistSession("main")!;
			expect(session.toolchainRevisionId).toBe(
				"toolchain:parametric3d.studio@11",
			);
			const adapter = h.toolchain.registry.get(session.adapterRef)!;
			const requestId = crypto.randomUUID();
			const saved = await h.store.write((tx) =>
				adapter.invokeInTransaction(tx, {
					operationName: "parametric3d.save",
					input: { workRef: first.work.workRef, expectedRevision: 1 },
					requestId,
					issuedAt: new Date().toISOString(),
					origin: {
						kind: "ui",
						scope: "default",
						actionRequestId: requestId,
						conversationId: "main",
					},
				}),
			);
			expect(saved.receipt).toMatchObject({
				state: "saved",
				version: 1,
				revision: 2,
			});
			const waiting = intake.ask("背もたれを後ろに15度倒して");
			await Promise.race([
				ready.promise,
				waiting.then(() => {
					throw new Error("fixture_never_reached_regression");
				}),
			]);
			const partial = await candidate.work();
			expect(partial.revision).toBe(3);
			expect(partial.dirty).toBe(true);
			expect((await measureBox(partial.script)).contact).toBe(false);
			// Rehearse the operator's stop. Neither registry is rewritten and no
			// operation is automatically undone or forwarded to the other work.
			intake = baseline;
			const active = h.dialogue.specialistSession("main")!.activeRunId!;
			await h.dialogue.cancel(active);
			release.resolve();
			const stopped = await waiting;
			expect(stopped.run.status).toBe("cancelled");
			expect(stopped.answer).toBeNull();
			expect(stopped.work.script).toBe(partial.script);
			expect(stopped.work.revision).toBe(3);
			const next = await intake.ask(specimens.simple.request);
			expect(
				intake.h.dialogue.specialistSession("main")!.toolchainRevisionId,
			).toBe("toolchain:parametric3d.studio@10");
			expect(next.answer).toBe(specimens.simple.text);
			expect((await scoreFixture("simple", next.work)).passed).toBe(true);
			expect(next.work.workRef).not.toBe(partial.workRef);
			expect(intake.prompts).toHaveLength(1);
			const retained = await candidate.work();
			expect(retained.savedRef).toBeTruthy();
			expect(retained.savedRef).toBe(partial.savedRef);
			expect(retained.revision).toBe(3);
			expect(retained.script).toBe(partial.script);
			expect(
				h.store.read((tx) => adapter.snapshotInTransaction(tx)),
			).toMatchObject({ items: [{ id: retained.savedRef, savedRevision: 1 }] });
			expect(
				h.store.read((tx) => adapter.readInTransaction(tx, requestId))?.receipt,
			).toEqual(saved.receipt);
			expect(h.dialogue.specialistSession("main")?.activeRunId).toBeNull();
		} finally {
			release.resolve();
			await candidate.h.close();
			await baseline.h.close();
		}
	},
	45000,
);

local(
	"C2: an inspection that reaches the deadline on revision two cannot certify it with either version's result",
	async () => {
		const candidate = await replay3d(jointSteps());
		const clock = spyOn(Date, "now");
		try {
			await installCandidate(candidate.h);
			const doc = candidate.h.toolchain.registry.get("adapter:parametric3d@1")!
				.session!.document!;
			const read = doc.readInTransaction.bind(doc);
			let late = 0;
			doc.readInTransaction = (tx, ref) => {
				const value = read(tx, ref);
				if (!value?.inspection) return value;
				const original = value.inspection;
				return {
					...value,
					inspection: {
						...original,
						inspect(input) {
							const result = original.inspect(input);
							if (value.revision === 2 && !input.operation) {
								late++;
								// The real measurement just returned. Advance only the host's
								// immediately following deadline check, leaving timers untouched.
								clock.mockReturnValueOnce(input.deadline);
							}
							return result;
						},
					},
				};
			};
			const result = await candidate.ask(specimens.joint.request);
			expect(late).toBe(1);
			expect(result.work.revision).toBe(2);
			expect(result.work.dirty).toBe(true);
			expect((await measureBox(result.work.script)).angle).toBeCloseTo(15, 2);
			expect(result.run.error).toBe("specialist_turn_timeout");
			expect(result.answer).toContain("検査を完了できません");
			expect(result.answer).not.toContain("0度");
			expect(result.answer).not.toContain("15度");
			expect(result.answer).not.toContain("保存");
			expect(candidate.prompts).toHaveLength(2);
		} finally {
			clock.mockRestore();
			await candidate.h.close();
		}
	},
	45000,
);

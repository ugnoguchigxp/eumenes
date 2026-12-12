import { test, expect } from "bun:test";
import { createFormaCliExecutor } from "../../domains/parametric3d";
import {
	firstWrite,
	rotate,
	measureBox,
	specimens,
	tolerance,
} from "../../domains/parametric3d/test/reliability.fixture";
import {
	installCandidate,
	proposal,
	jointSteps,
	angleGoal,
	contactGoal,
	sizeGoal,
	goals,
} from "./parametric3d-candidate.fixture";
import { replay3d } from "./parametric3d-replay.fixture";

const fixture = (
	name: string,
	steps: unknown[],
	run: (rig: Awaited<ReturnType<typeof replay3d>>) => Promise<void>,
) =>
	test.skipIf(!createFormaCliExecutor().available())(
		name,
		async () => {
			const rig = await replay3d([...steps]);
			try {
				expect(await installCandidate(rig.h)).toHaveLength(4);
				expect(await installCandidate(rig.h)).toHaveLength(0);
				await run(rig);
			} finally {
				await rig.h.close();
			}
		},
		45000,
	);
fixture(
	"C1+C2 simultaneous request: intermediate text does not end the edit",
	jointSteps(),
	async ({ ask, prompts }) => {
		const { run, answer, work } = await ask(specimens.joint.request);
		expect(run.status).toBe("completed");
		expect(run.error).toBeNull();
		expect(work).toMatchObject({ revision: 2, savedRef: null, dirty: true });
		expect(prompts).toHaveLength(2);
		expect(prompts[1]!.at(-1)).toContain('"reason":"angle_mismatch"');
		expect(prompts[1]!.at(-1)).toContain('"observed":0');
		const { angle, contact } = await measureBox(work.script);
		expect(Math.abs(angle - 15)).toBeLessThan(tolerance);
		expect(contact).toBe(true);
		expect(answer).toContain("下書きの第2版");
		expect(answer).toContain("15度");
		expect(answer).toContain("接触");
		expect(answer).not.toContain("保存");
	},
);
fixture(
	"a simple write is checked in a single model call; invented save is never spoken",
	[
		proposal({ ...firstWrite(specimens.simple), text: "保存しました。" }, [
			sizeGoal,
		]),
	],
	async ({ ask, prompts }) => {
		const { answer, work } = await ask(specimens.simple.request);
		expect(work.revision).toBe(1);
		expect(work.savedRef).toBeNull();
		expect(answer).toContain("80×80×5mm");
		expect(answer).not.toContain("保存");
		expect(prompts).toHaveLength(1);
	},
);
fixture(
	"partial success reports the measured angle and the gap with no invented save",
	jointSteps(true),
	async ({ ask, prompts }) => {
		const { answer, work } = await ask(specimens.joint.request);
		expect(work.revision).toBe(2);
		expect((await measureBox(work.script)).contact).toBe(false);
		expect(answer).toContain("隙間");
		expect(answer).toContain("修正と再検査");
		expect(answer).not.toContain("接していない部品");
		expect(answer).not.toContain("確認できない");
		expect(answer).toContain("15度");
		expect(answer).toContain("止めました");
		expect(answer).not.toContain("保存");
		expect(prompts).toHaveLength(3);
	},
);
fixture(
	"a fourth call can change and verify without text",
	[
		"bad",
		proposal(firstWrite(specimens.joint), goals, "continue"),
		"bad",
		proposal({ ...rotate, text: undefined }),
	],
	async ({ ask, prompts }) => {
		const { answer, work } = await ask(specimens.joint.request);
		expect(work.revision).toBe(2);
		expect(answer).toContain("下書きの第2版");
		expect(prompts).toHaveLength(4);
	},
);
fixture(
	"valid write survives two broken followups with no completion",
	[proposal(firstWrite(specimens.joint), goals, "continue"), "bad", "bad"],
	async ({ ask }) => {
		const { run, answer, work } = await ask(specimens.joint.request);
		expect(work.revision).toBe(1);
		expect(run.error).toBe("verification_interrupted");
		expect(answer).toContain("止めました");
	},
);
fixture(
	"missing or unsourced requirements never certify a draft",
	[firstWrite(specimens.joint), { action: "reply", text: "保存済みです。" }],
	async ({ ask }) => {
		const { answer } = await ask(specimens.joint.request);
		expect(answer).toContain("出典");
		expect(answer).toContain("条件の確認");
		expect(answer).not.toContain("修正と再検査");
		expect(answer).not.toContain("保存");
	},
);
fixture(
	"separate request, already at target, then another five degrees",
	[
		proposal(firstWrite(specimens.joint), [contactGoal]),
		proposal(rotate, [angleGoal]),
		proposal(rotate, [{ ...angleGoal, id: "renew", supersedes: ["angle"] }]),
		proposal({ ...rotate, arguments: { ...rotate.arguments, degrees: 5 } }, [
			{
				...angleGoal,
				id: "extra",
				check: { ...angleGoal.check, mode: "additional", degrees: 5 },
				supersedes: ["renew"],
			},
		]),
	],
	async ({ ask, prompts }) => {
		expect((await ask("椅子を作って")).work.revision).toBe(1);
		const next = await ask("背もたれを後ろに15度にして");
		expect(next.work.revision).toBe(2);
		expect((await measureBox(next.work.script)).angle).toBeCloseTo(15, 2);
		expect((await ask("やはり後ろに15度にして")).work.revision).toBe(2);
		const extra = await ask("さらに5度倒して");
		expect(extra.work.revision).toBe(3);
		expect((await measureBox(extra.work.script)).angle).toBeCloseTo(20, 2);
		expect(extra.run.error).toBeNull();
		expect(extra.answer).toContain("20度");
		expect(extra.answer).toContain("下書きの第3版");
		expect((await measureBox(extra.work.script)).contact).toBe(true);
		expect(prompts).toHaveLength(4);
	},
);

fixture(
	"all checks passed without final intent: ask only for the reply and never rewrite",
	[
		proposal(firstWrite(specimens.simple), [sizeGoal], "continue"),
		proposal({
			...firstWrite(specimens.simple),
			arguments: {
				...firstWrite(specimens.simple).arguments,
				baseRevision: 1,
				title: "repeat",
			},
		}),
	],
	async ({ ask, prompts }) => {
		const result = await ask(specimens.simple.request);
		expect(prompts).toHaveLength(2);
		expect(prompts[1]!.at(-1)).toContain('"replyOnly":true');
		expect(result.work.revision).toBe(1);
		expect(result.answer).toContain("下書きの第1版");
	},
);
fixture(
	"an identical draft with an unmet condition is not success",
	[
		proposal(firstWrite(specimens.joint), goals, "continue"),
		proposal({
			...firstWrite(specimens.joint),
			arguments: { ...firstWrite(specimens.joint).arguments, baseRevision: 1 },
		}),
	],
	async ({ ask, prompts }) => {
		const result = await ask(specimens.joint.request);
		expect(result.work.revision).toBe(1);
		expect(prompts).toHaveLength(2);
		expect(result.answer).toContain("止めました");
		expect(result.answer).toContain("0度");
	},
);
fixture(
	"a premature reply cannot relax a mandatory requirement on the same source",
	[
		proposal(firstWrite(specimens.joint), goals, "continue"),
		(p: string[]) => ({
			...proposal({ action: "reply", text: "完了しました。" })(p),
			stateUpdate: {
				upserts: [],
				removals: [
					{
						id: "angle",
						sourceRefs: proposal({}, goals)(p).completion.reviewed,
					},
				],
			},
		}),
		proposal(rotate),
	],
	async ({ ask, prompts }) => {
		const result = await ask(specimens.joint.request);
		expect(prompts[2]!.at(-1)).toContain("correction_source_required");
		expect(result.work.revision).toBe(2);
		expect(result.answer).toContain("15度");
	},
);
fixture(
	"a missing user source after a rejected proposal cannot be certified",
	[
		(p: string[]) => {
			const value = proposal(firstWrite(specimens.simple), [sizeGoal])(p);
			value.stateUpdate.upserts[0]!.sourceRefs = ["invented"];
			return value;
		},
		{ action: "reply", text: "保存しました。" },
	],
	async ({ ask }) => {
		const result = await ask(specimens.simple.request);
		expect(result.work.revision).toBe(0);
		expect(result.answer).toContain("出典");
		expect(result.answer).not.toContain("保存");
	},
);
fixture(
	"consultation and necessary target question use their own exits",
	[
		{ action: "reply", text: "板の厚みで重さが変わります。" },
		{
			action: "ask",
			reason: "target",
			assumed: null,
			text: "どの部品を動かしますか。",
		},
	],
	async ({ ask }) => {
		expect((await ask("重さの考え方を教えて")).answer).toBe(
			"板の厚みで重さが変わります。",
		);
		const result = await ask("あれを動かして");
		expect(result.answer).toBe("どの部品を動かしますか。");
		expect(result.work.revision).toBe(0);
	},
);
for (const race of ["cancel", "edit", "restore"] as const) {
	const ready = Promise.withResolvers<void>(),
		release = Promise.withResolvers<void>();
	const wait = async (p: string[]) => {
		ready.resolve();
		await release.promise;
		return proposal(rotate)(p);
	};
	fixture(
		"a late tilt is not adopted after " + race,
		[proposal(firstWrite(specimens.joint), goals, "continue"), wait],
		async ({ h, ask, work }) => {
			const done = ask(specimens.joint.request);
			try {
				await ready.promise;
				const session = h.dialogue.specialistSession("main")!;
				const runId = session.activeRunId!;
				expect((await work()).revision).toBe(1);
				if (race === "cancel") await h.dialogue.cancel(runId);
				else {
					const adapter = h.toolchain.registry.get(session.adapterRef)!;
					// UI cannot preempt an active writer. Inject a same-owner replacement to
					// exercise the revision guard behind this first line of defence too.
					const origin = {
						kind: "ui" as const,
						scope: "default",
						actionRequestId: crypto.randomUUID(),
						conversationId: "main",
					};
					const doc = adapter.session!.document!;
					const change = doc.check(specimens.simple.script);
					if (!change.ok) throw new Error("invalid_fixture");
					if (race === "restore")
						await expect(
							h.store.write((tx) =>
								adapter.invokeInTransaction(tx, {
									operationName: "parametric3d.screen-restore",
									input: {
										workRef: session.workRef,
										expectedRevision: 1,
										version: 1,
									},
									requestId: crypto.randomUUID(),
									issuedAt: new Date().toISOString(),
									origin,
								}),
							),
						).rejects.toThrow("generation_in_progress");
					else
						await expect(
							h.store.write((tx) =>
								doc.commitInTransaction(tx, session.workRef, {
									baseRevision: 1,
									value: change.value,
									origin,
								}),
							),
						).rejects.toThrow("generation_in_progress");
					await h.store.write((tx) =>
						doc.commitInTransaction(tx, session.workRef, {
							baseRevision: 1,
							value: change.value,
							origin: {
								kind: "specialist",
								sessionId: session.id,
								runId,
								conversationId: "main",
								workRef: session.workRef,
							},
						}),
					);
				}
			} finally {
				release.resolve();
			}
			const result = await done;
			expect(result.run.status).toBe(
				race === "cancel" ? "cancelled" : "failed",
			);
			expect(result.answer).toBeNull();
			expect(result.work.revision).toBe(race === "cancel" ? 1 : 2);
			expect(result.work.script).not.toContain("# [tilt]");
		},
	);
}

fixture(
	"a malformed state-only change cannot discard an otherwise verified operation",
	[
		proposal(firstWrite(specimens.joint), goals, "continue"),
		{
			...rotate,
			stateUpdate: { upserts: "broken" },
			completion: { intent: "continue", reviewed: [] },
		},
		proposal({ action: "reply", text: "保存しました。" }),
	],
	async ({ ask, prompts }) => {
		const result = await ask(specimens.joint.request);
		expect(result.work.revision).toBe(2);
		expect(prompts[2]!.at(-1)).toContain('"invalidUpdate":true');
		expect(result.answer).toContain("下書きの第2版");
		expect(result.answer).not.toContain("保存");
	},
);
fixture(
	"repair a gap only, preserving the already measured angle",
	[
		...jointSteps(true).slice(0, 2),
		proposal({
			action: "invoke",
			tool: "doc.edit",
			arguments: {
				baseRevision: 2,
				edits: [{ old: "  # [tilt]", new: " | move(0, 0, -20)  # [tilt]" }],
			},
		}),
	],
	async ({ ask, prompts }) => {
		const result = await ask(specimens.joint.request);
		expect(result.work.revision).toBe(3);
		expect(result.work.script.match(/# \[tilt\]/g)).toHaveLength(1);
		const measured = await measureBox(result.work.script);
		expect(measured.angle).toBeCloseTo(15, 2);
		expect(measured.contact).toBe(true);
		expect(result.answer).toContain("下書きの第3版");
		expect(prompts).toHaveLength(3);
	},
);

fixture(
	"correct a forward 10 degree tilt by 25 degrees, not 15",
	[
		proposal(firstWrite(specimens.joint), [contactGoal]),
		proposal(
			{
				...rotate,
				arguments: { ...rotate.arguments, topToward: "-y", degrees: 10 },
			},
			[
				{
					...angleGoal,
					id: "forward",
					check: { ...angleGoal.check, degrees: -10 },
				},
			],
		),
		proposal({ ...rotate, arguments: { ...rotate.arguments, degrees: 25 } }, [
			{ ...angleGoal, supersedes: ["forward"] },
		]),
	],
	async ({ ask, prompts }) => {
		await ask("椅子を作って");
		const initial = await ask("前に10度傾けて");
		expect((await measureBox(initial.work.script)).angle).toBeCloseTo(-10, 2);
		const result = await ask("やはり後ろに15度にして");
		expect(result.work.revision).toBe(3);
		const measured = await measureBox(result.work.script);
		expect(measured.angle).toBeCloseTo(15, 2);
		expect(measured.contact).toBe(true);
		expect(result.answer).toContain("下書きの第3版");
		expect(prompts).toHaveLength(3);
	},
);
fixture(
	"a different part can tilt in the negative X direction",
	[
		proposal(
			{
				...firstWrite(specimens.joint),
				arguments: {
					...firstWrite(specimens.joint).arguments,
					content: specimens.joint.script.replace(
						"back = box(400,20,450,at=(0,180",
						"panel = box(20,400,450,at=(-180,0",
					),
				},
			},
			[
				{ ...contactGoal, target: "panel" },
				{
					...angleGoal,
					target: "panel",
					check: { ...angleGoal.check, toward: "-x" },
				},
			],
			"continue",
		),
		proposal({
			...rotate,
			arguments: { ...rotate.arguments, part: "panel", topToward: "-x" },
		}),
	],
	async ({ ask }) => {
		const result = await ask("天板に左へ15度傾いた仕切り板を付けて");
		const measured = await measureBox(
			result.work.script,
			"panel",
			"seat",
			"-x",
		);
		expect(measured.angle).toBeCloseTo(15, 2);
		expect(measured.contact).toBe(true);
		expect(result.answer).toContain("下書きの第2版");
	},
);

const queriedWrite = firstWrite(specimens.joint);
queriedWrite.arguments.content += "\n" + "section(back, 500)\n".repeat(17);
fixture(
	"verified tilt reads its own end sections past the display query limit",
	[
		proposal(queriedWrite, goals, "continue"),
		proposal(rotate),
		proposal({ action: "reply", text: "確認しました。" }),
	],
	async ({ ask, prompts }) => {
		const { work, answer } = await ask(specimens.joint.request);
		expect(work).toMatchObject({ revision: 2, savedRef: null });
		expect(prompts).toHaveLength(2);
		const { angle, contact } = await measureBox(work.script);
		expect(Math.abs(angle - 15)).toBeLessThan(tolerance);
		expect(contact).toBe(true);
		expect(answer).toContain("下書きの第2版");
	},
);
fixture(
	"a rejected cyclic graph leaves no confirmed conditions that prevent same-source repair",
	[
		(p: string[]) => {
			const step = proposal(firstWrite(specimens.joint), goals, "continue")(p);
			return {
				...step,
				stateUpdate: {
					...step.stateUpdate,
					upserts: step.stateUpdate.upserts.map((f) => ({
						...f,
						value: { ...f.value, dependsOn: [f.id] },
					})),
				},
			};
		},
		...jointSteps(),
	],
	async ({ ask, prompts }) => {
		const { work, answer } = await ask(specimens.joint.request);
		expect(work).toMatchObject({ revision: 2, savedRef: null });
		expect(prompts).toHaveLength(3);
		expect(prompts[1]!.at(-1)).toContain('"invalidUpdate":true');
		expect(answer).toContain("下書きの第2版");
	},
);
fixture(
	"an intervening view does not detach the checks from the adopted state",
	[
		jointSteps()[0],
		proposal({ action: "invoke", tool: "doc.view", arguments: {} }),
		proposal(rotate),
	],
	async ({ ask, prompts }) => {
		const { work, answer } = await ask(specimens.joint.request);
		expect(work.revision).toBe(2);
		expect(prompts).toHaveLength(3);
		expect(answer).toContain("下書きの第2版");
	},
);

fixture(
	"conditions proposed alongside a view still require verification on the following reply",
	[
		proposal(
			{ action: "invoke", tool: "doc.view", arguments: {} },
			goals,
			"continue",
		),
		{ action: "reply", text: "保存しました。" },
		proposal({ action: "reply", text: "保存しました。" }),
	],
	async ({ ask }) => {
		const { work, answer } = await ask(specimens.joint.request);
		expect(work.revision).toBe(0);
		expect(answer).not.toContain("保存");
		expect(answer).toContain("止めました");
	},
);
fixture(
	"reviewing an invented reference along with the required source cannot end the turn",
	[
		(p: string[]) => {
			const step = proposal(firstWrite(specimens.simple), [sizeGoal])(p);
			step.completion.reviewed.push("unknown");
			return step;
		},
		proposal({ action: "reply", text: "確認しました。" }),
	],
	async ({ ask, prompts }) => {
		const { work, answer } = await ask(specimens.simple.request);
		expect(work.revision).toBe(1);
		expect(prompts).toHaveLength(2);
		expect(prompts[1]!.at(-1)).toContain('"replyOnly":true');
		expect(answer).toContain("下書きの第1版");
	},
);

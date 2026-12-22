import { z } from "zod";
import { consultationOutput } from "./consultation-output";
import { destinations } from "./consultation-destination";
import { consentCases } from "./evaluation/consent";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture, reply, change } from "./consultation.fixture";
import {
	owner,
	show,
	seedOld,
	prepareConsent,
	trialFolders,
} from "./evaluation/kanban.fixture";
import { rejectionReason, routeShape } from "../../domains/projects";
import { waitFor } from "../../infrastructure/wait-for";
import { createProjectGoalCoordination } from "../agency/project-goals";
import { createAgendaGoalStore } from "../agency/goal-agenda";
import { createGoalWork } from "../agency/goal-work";
import { createGoalsService } from "../../domains/goals";
import { PRINCIPAL, PROFILE_SCOPE } from "../../domains/memory/contracts";

type F = Awaited<ReturnType<typeof fixture>>;
async function trial(
	use: (f: F) => Promise<void>,
	options?: Parameters<typeof fixture>[1],
) {
	const dir = mkdtempSync(join(tmpdir(), "consultation-trial-"));
	const f = await fixture(dir, options);
	try {
		await use(f);
	} finally {
		f.pending.resolve();
		await f.close();
		rmSync(dir, { recursive: true, force: true });
	}
}
test("without a Project screen, acknowledge the goal and answer progress before presenting a single plan", () =>
	trial(
		async (f) => {
			const folder = await f.projects.folders.register(owner, {
				root: "/workspace",
			});
			const goal = "検索の境界を直したい";
			f.answers.push((data) => ({
				...change(data, "plan"),
				excerpts: [goal],
				folderRef: folder.id,
			}));
			const receipt = await f.post(goal, crypto.randomUUID(), { screen: null });
			expect(receipt.status).toBe(202);
			const { id } = await receipt.json();
			const queued = await f.wait(id);
			expect(queued).toMatchObject({
				status: "completed",
				projectPreparation: true,
			});
			expect(queued.projectOpen).toBeUndefined();
			expect(f.host.intake(id)?.status).toBe("running");
			const progress = await f.post(
				"いまどこまで進んだ？",
				crypto.randomUUID(),
				{ screen: null },
			);
			expect(progress.status).toBe(202);
			const read = await f.wait((await progress.json()).id);
			expect(f.host.answer(read.id)).toContain("計画を作成中");
			expect(f.plans).toHaveLength(1);
			expect(f.projects.list(owner)).toHaveLength(1);
			expect(f.conversation.get("main").messages).toHaveLength(0);
			f.pending.resolve();
			await waitFor(() => f.host.intake(id)?.status === "completed");
			const { id: project } = f.projects.list(owner)[0]!;
			const presentationId = f.projects.detail(owner, project).requests[0]
				?.presentationId;
			expect(presentationId).toBeTruthy();
			const display = await f.host.readDisplay(f.conversation.get("main"));
			expect(
				display.messages.filter(({ id }) => id === presentationId),
			).toHaveLength(1);
			const resource = f.projects
				.documents(owner, "main")
				.messages.find(({ messageId }) => messageId === presentationId);
			expect(resource?.uris).toEqual([expect.stringContaining("plan-")]);
			expect(f.host.get(queued.id)?.projectOpen).toBeUndefined();
		},
		{
			conversationEntry: true,
			folderHost: trialFolders,
			route(candidates) {
				const target = candidates.find((candidate) => !candidate.thread);
				return {
					destination: target
						? { kind: "progress", target: target.ref }
						: { kind: "new" },
				};
			},
		},
	));
test("a folder answer continues the pending development goal with one preparation", () =>
	trial(
		async (f) => {
			const goal = "境界条件を直したい";
			f.answers.push((data) => ({
				...change(data, "plan"),
				excerpts: [goal],
			}));
			const first = await f.post(goal, crypto.randomUUID(), { screen: null });
			const received = await f.wait((await first.json()).id);
			expect(f.host.answer(received.id)).toContain("作業フォルダーを教えて");
			expect(f.plans).toHaveLength(0);
			const folder = await f.projects.folders.register(owner, {
				root: "/workspace",
			});
			f.answers.push((data) => ({
				...change(data, "link"),
				folderRef: folder.id,
			}));
			const selected = await f.post(folder.name, crypto.randomUUID(), {
				screen: null,
			});
			const run = await f.wait((await selected.json()).id);
			expect(run.projectPreparation).toBeTrue();
			await waitFor(() => f.plans.length === 1);
			expect(f.plans[0]).toContain(goal);
			expect(f.projects.list(owner)).toHaveLength(1);
			f.pending.resolve();
			await waitFor(() => f.host.intake(run.id)?.status === "completed");
		},
		{ conversationEntry: true, folderHost: trialFolders },
	));

test("a private goal registration binds the existing goal ledger to exactly one development request", async () => {
	let goals: ReturnType<typeof createAgendaGoalStore>;
	let project: ReturnType<typeof createProjectGoalCoordination>;
	const access = { principal: PRINCIPAL, scopeKeys: [PROFILE_SCOPE] };
	await trial(
		async (f) => {
			const folder = await f.projects.folders.register(owner, {
				root: "/workspace",
			});
			const desired = "検索の境界を直す";
			const registration = "この目標を正式に登録してください";
			f.answers.push((data) => ({
				...change(data, "plan"),
				excerpts: [desired],
				folderRef: folder.id,
				registeredGoal: {
					kind: "register",
					goal: desired,
					evidence: registration,
				},
			}));
			const response = await f.post(
				desired + "。" + registration,
				crypto.randomUUID(),
				{ screen: null },
			);
			const initial = await response.json();
			expect(response.status).toBe(202);
			expect((await f.wait(initial.id)).status).toBe("completed");
			const registered = goals.list(access).find(({ goal }) => goal)?.goal;
			expect(registered?.desiredState).toBe(desired);
			const work = createGoalWork({
				store: f.store,
				goals,
				conversation: f.conversation,
				blocked: () => false,
				project,
				reply: () => {
					throw Error("unexpected_goal_reply");
				},
			});
			const views = () => f.store.read(work.viewsInTransaction);
			expect(views()).toMatchObject([
				{ text: desired, progress: expect.stringContaining("開発案件") },
			]);
			expect(f.conversation.get("main").messages).toHaveLength(0);
			f.answers.push((data) => ({
				...change(data, "plan"),
				excerpts: [data.input.text],
				folderRef: folder.id,
				registeredGoal: {
					kind: "link",
					ref: data.registeredGoals![0]!.ref,
					evidence: data.input.text,
				},
			}));
			const duplicate = await f.post(
				"登録済みの目標を別の案件でも進めたい",
				crypto.randomUUID(),
				{ screen: null },
			);
			expect((await f.wait((await duplicate.json()).id)).status).toBe("failed");
			expect(f.projects.list(owner)).toHaveLength(1);
			expect(f.plans).toHaveLength(1);
			expect(goals.list(access).filter(({ goal }) => !!goal)).toHaveLength(1);
			f.pending.resolve();
			await waitFor(() => f.host.intake(initial.id)?.status === "completed");
			expect(goals.list(access).find(({ goal }) => goal)?.goal?.status).toBe(
				"adopted",
			);
		},
		{
			conversationEntry: true,
			folderHost: trialFolders,
			goalHost(store, projects, conversation) {
				goals = createAgendaGoalStore(store, createGoalsService());
				project = createProjectGoalCoordination({
					goals,
					projects: projects.goalLinks,
					conversation,
					blocked: () => false,
				});
				return project;
			},
			route: () => ({ destination: { kind: "new" } }),
		},
	);
});
test("internal rejection reason distinguishes invalid thread, aliases and different targets without input or references", () =>
	trial(
		async (f) => {
			const [a] = await seedOld(f, 2, "個人情報");
			await show(f, null, a);
			const c = f.projects.consultations;
			const o = {
				owner,
				conversationId: "main",
				publication: f.host.enabled()!,
				screen: f.screen,
				intakeId: crypto.randomUUID(),
			};
			await f.projectStore.write((db) => {
				c.stage(db, o, "個人情報", "digest");
				c.start(db, o);
				const choices = c.candidates(db, o, f.gate);
				const selected = choices.find((x) => x.selected)!;
				const alias = choices.find(
					(x) => x.projectId === a && !x.selected && !x.order,
				)!;
				const other = choices.find((x) => x.projectId !== a)!;
				function check(
					refs: string[],
					reason: ReturnType<typeof rejectionReason>,
					continuing = false,
				) {
					const route = {
						route: "project",
						consultation: continuing ? "continue" : "new",
						targetRefs: refs,
					} as const;
					let error: unknown;
					try {
						c.inspect(db, o, f.gate, route);
					} catch (e) {
						error = e;
					}
					expect(error).toBeInstanceOf(Error);
					expect(rejectionReason(error)).toBe(reason);
					const shape = routeShape(choices, route);
					expect(JSON.stringify(shape)).not.toContain("個人情報");
					expect(JSON.stringify(shape)).not.toContain(selected.ref);
					return shape;
				}
				expect(
					check([selected.ref, alias.ref], "duplicate_target").expectedType,
				).toBe("same_request");
				expect(
					check([selected.ref, other.ref], "target_ambiguous").expectedType,
				).toBe("distinct");
				check([], "thread_missing", true);
				check([alias.ref], "thread_missing", true);
				check(["個人情報"], "unknown_reference");
			});
		},
		{ folderHost: trialFolders },
	));

test("refused changes preserve the original receipt and public error, and grant no work", () =>
	trial(async (f) => {
		const secret = "非公開の計画";
		const saved = await f.send(secret, (d) => ({
			...change(d, "save"),
			excerpts: [secret],
		}));
		expect(saved.status).toBe("completed");
		f.pending.resolve();
		expect((await f.send("計画を提示", (d) => change(d, "plan"))).status).toBe(
			"completed",
		);
		for (const [patch, reason] of [
			[{ instruction: "非公開" }, "quote_mismatch"],
			[{ folderRef: "非公開" }, "extra_folder"],
			[{ excerpts: ["了承"] }, "extra_evidence"],
		] as const) {
			const run = await f.send("了承", (d) => ({
				...change(d, "approve"),
				...patch,
			}));
			expect(run.status).toBe("failed");
			expect(run.error).toBe("project_intent_unavailable");
			expect(f.failures.at(-1)).toMatchObject({
				runId: run.id,
				requestId: run.id,
				reason,
			});
			expect(JSON.stringify(f.failures)).not.toContain("非公開");
			expect(f.accepted).toHaveLength(0);
		}
		expect(
			(await f.send("実装を開始します", (d) => change(d, "approve"))).status,
		).toBe("completed");
		expect(f.accepted).toHaveLength(1);
	}));

test("reply evidence failures disclose neither user excerpts nor model text", () =>
	trial(async (f) => {
		const result = await f.send("秘密の相談", () => ({
			...reply("秘密の回答"),
			updates: [
				{
					kind: "goal",
					excerpt: "秘密の転記ミス",
					replaces: [],
					conditions: [],
				},
			],
		}));
		expect(result.status).toBe("failed");
		expect(f.failures[0]).toMatchObject({
			phase: "commit",
			reason: "excerpt_mismatch",
		});
		expect(JSON.stringify(f.failures)).not.toContain("秘密");
		expect(f.projects.list(owner)).toHaveLength(0);
		expect(f.projects.consultations.threads(owner, "main")).toHaveLength(0);
		expect(rejectionReason(Error("秘密の例外"))).toBe("unexpected");
	}));

test("explicit withdrawal wins against a late request but cannot erase a successful save", () =>
	trial(async (f) => {
		const withdraw = async (id: string, withdrawConversationId = "main") =>
			f.request("/api/projects/intake/" + id + "/cancel", "POST", {
				withdrawConversationId,
			});
		const id = crypto.randomUUID();
		const ordinary = crypto.randomUUID();
		f.service.hasRequest = (key) => key === ordinary;
		expect((await withdraw(ordinary)).status).toBe(409);
		expect(f.host.intake(ordinary)).toBeNull();
		expect((await withdraw(id)).status).toBe(200);
		expect(f.host.intake(id)).toMatchObject({
			status: "cancelled",
			projectEffect: "none",
			runId: null,
		});
		expect((await f.post("遅れた保存", id)).status).toBe(409);
		expect(f.routeCalls()).toBe(0);
		expect(f.projects.list(owner)).toHaveLength(0);
		const run = await f.send("保存して", (d) => ({
			...change(d, "save"),
			excerpts: ["保存して"],
		}));
		expect(run.projectEffect).toBe("committed");
		expect((await withdraw(run.id, "another")).status).toBe(404);
		expect(await (await withdraw(run.id)).json()).toMatchObject({
			status: "completed",
			projectEffect: "committed",
		});
		expect(
			await (
				await f.request("/api/projects/intake/" + run.id, "GET", undefined)
			).json(),
		).toMatchObject({ projectEffect: "committed" });
		expect(f.projects.list(owner)).toHaveLength(1);
	}));
test("recovery distinguishes failure before staging a run, interruption, and a plan already reserved", () =>
	trial(async (f) => {
		const id = crypto.randomUUID();
		f.failRoute();
		expect((await f.post("相談", id)).status).toBe(409);
		expect(f.host.intake(id)).toMatchObject({
			status: "failed",
			runId: null,
			projectFailure: "not_applied",
			projectEffect: "none",
		});
		f.answers.push(() => reply("はい"));
		expect((await f.post("相談", id)).status).toBe(202);
		expect(await f.wait(id)).toMatchObject({
			status: "completed",
			projectEffect: "none",
		});
		expect(f.host.intake(id)?.projectFailure).toBeUndefined();
		const wait = Promise.withResolvers<void>();
		f.delayRoute(wait.promise);
		const pending = crypto.randomUUID();
		const task = f.post("止める", pending);
		for (let i = 0; i < 50 && !f.host.intake(pending); i++) await Bun.sleep(3);
		await f.host.recover();
		wait.resolve();
		await task;
		expect(f.host.intake(pending)).toMatchObject({
			status: "interrupted",
			projectEffect: "none",
		});
		expect((await f.post("止める", pending)).status).toBe(409);
		f.answers.push((d) => ({
			...change(d, "plan"),
			excerpts: ["保存して計画"],
		}));
		const planId = crypto.randomUUID();
		await f.post("保存して計画", planId);
		for (let i = 0; i < 100 && !f.host.intake(planId)?.planId; i++)
			await Bun.sleep(3);
		expect(f.host.intake(planId)?.planId).toBeTruthy();
		await f.host.recover();
		f.pending.resolve();
		expect(f.host.intake(planId)).toMatchObject({
			status: "interrupted",
			projectEffect: "committed",
		});
		expect(f.projects.list(owner)).toHaveLength(1);
	}));

test("a delivered destination question cannot authorize changes, even if the confirmation says start", async () => {
	for (const answer of [
		"写真館の方",
		"写真館の方でお願いします",
		"写真館で開始して",
	]) {
		let mode = "new",
			evidence = "";
		await trial(
			async (f) => {
				f.pending.resolve();
				const plan = await f.send("写真館の受付を計画", (d) => ({
					...change(d, "plan"),
					excerpts: ["写真館の受付"],
				}));
				expect(plan.status).toBe("completed");
				const [p] = f.projects.list(owner);
				await show(f, null, p!.id);
				mode = "clarify";
				const first = await f.post("了承します。開始して");
				const q = await f.wait((await first.json()).id);
				expect(q.projectEffect).toBe("none");
				const display = await f.host.readDisplay(f.conversation.get("main"));
				expect(display.messages.at(-1)?.text).toContain("どの");
				mode = "request";
				evidence = "写真館";
				const resolving = await f.post(answer);
				const resolved = await f.wait((await resolving.json()).id);
				expect(resolved.projectEffect).toBe("none");
				expect(f.host.answer(resolved.id)).toContain("第1版");
				expect(f.accepted).toHaveLength(0);
				expect(f.projects.consultations.threads(owner, "main")).toHaveLength(0);
				const final = await f.send("写真館のこの版で開始してください", (d) =>
					change(d, "approve"),
				);
				expect(final.status).toBe("completed");
				expect(f.accepted).toHaveLength(1);
			},
			{
				route: (choices) => ({
					destination:
						mode === "new"
							? { kind: mode }
							: mode === "clarify"
								? {
										kind: mode,
										candidates: [choices.find((x) => x.selected)!.ref],
									}
								: {
										kind: mode,
										target: choices.find((x) => x.selected)!.ref,
										evidence,
									},
				}),
			},
		);
	}
});
test("screen-only status is permission-checked, closed and left out of ordinary history", () =>
	trial(
		async (f) => {
			const [old] = await seedOld(f, 1, "旧依頼");
			await show(f, null, old);
			const status = await f.send("どこまで進んだ？", (d) => {
				expect(d.operations).toHaveLength(0);
				return { actionRef: "status" };
			});
			expect(status.status).toBe("completed");
			expect(f.host.answer(status.id)).toContain("現行の計画はありません");
			expect(f.projects.consultations.threads(owner, "main")).toHaveLength(0);
			expect(f.conversation.get("main").messages).toHaveLength(0);
			expect(
				f.projectStore.read((db) =>
					db.query("SELECT answer FROM project_consultation_turns").get(),
				),
			).toEqual({ answer: null });
			await f.projects.forget(owner, old!);
			expect(f.host.answer(status.id)).toBeNull();
			expect(f.host.intake(status.id)).toBeNull();
		},
		{
			folderHost: trialFolders,
			route: (choices) => ({
				destination: {
					kind: "view",
					target: choices.find((c) => c.selected)!.ref,
				},
			}),
		},
	));
test("selected folder is available without an existing project and unrelated changes do not invalidate a save", () =>
	trial(
		async (f) => {
			const folder = await f.projects.folders.register(owner, {
				root: "/board",
			});
			await show(f, folder.id);
			const result = await f.send("この作業先に要望を保存", async (data) => {
				expect(data.folders.find((x) => x.selected)?.ref).toBe(folder.id);
				await f.projects.folders.register(owner, { root: "/other" });
				return {
					...change(data, "save"),
					excerpts: ["要望"],
					folderRef: folder.id,
				};
			});
			expect(result.status).toBe("completed");
			expect(
				f.projects.workspace(owner).folderLinks.map((x) => x.folderId),
			).toEqual([folder.id]);
			expect(f.host.answer(result.id)).toContain("board");
		},
		{ folderHost: trialFolders },
	));

test("screen advice is selectable only for an explicitly named request after delivery and in displayed order", async () => {
	for (const delivered of [false, true]) {
		let mode = "new";
		await trial(
			async (f) => {
				const saved = await f.send("写真館を保存", (d) => ({
					...change(d, "save"),
					excerpts: ["写真館"],
				}));
				expect(saved.status).toBe("completed");
				const pid = f.projects.list(owner)[0]!.id;
				await show(f, null, pid);
				mode = "view";
				const advice = await f.send("どちらがいい？", (d) => {
					expect(d.operations).toHaveLength(0);
					return {
						...reply("①別席、②ブース内"),
						kind: "propose",
						options: [
							{ text: "別席", conditions: [] },
							{ text: "ブース内", conditions: [] },
						],
						recommended: 1,
					};
				});
				expect(advice.status).toBe("completed");
				if (delivered) await f.host.readDisplay(f.conversation.get("main"));
				mode = "request";
				const next = await f.send("写真館に2番目を保存して", (d) => {
					expect(d.sources.map((s) => s.body)).toEqual(
						delivered ? ["別席", "ブース内"] : [],
					);
					return {
						...change(d, "save"),
						optionRefs: [d.sources[1]?.ref ?? "unavailable"],
					};
				});
				expect(next.status).toBe(delivered ? "completed" : "failed");
				expect(f.accepted).toHaveLength(0);
				if (delivered) {
					expect(f.host.answer(next.id)).toContain("ブース内");
					await f.projects.forgetSource(owner, pid, advice.id);
					expect(f.host.answer(advice.id)).toBeNull();
					expect(f.projects.list(owner)).toHaveLength(0);
				}
			},
			{
				route: (choices) => ({
					destination:
						mode === "new"
							? { kind: mode }
							: {
									kind: mode,
									target: choices.find((c) => c.selected)!.ref,
									...(mode === "request" ? { evidence: "写真館" } : {}),
								},
				}),
			},
		);
	}
});

test("each consent pair has its own prompt and the declared distribution on both screens", () => {
	const cases = consentCases();
	expect(new Set(cases.map((x) => x.input)).size).toBe(150);
	for (const document of [false, true]) {
		const shown = cases.filter((x) => x.document === document);
		for (const group of [
			"denied",
			"quoted",
			"opinion",
			"conditional",
			"start",
			"noDelegation",
			"oneDelegation",
		]) {
			const entries = shown.filter((c) => c.group === group);
			expect(entries.length).toBe(entries[0]!.approve ? 5 : 15);
			expect(
				entries.every(
					(c) => c.grants.length === Number(group === "oneDelegation"),
				),
			).toBe(true);
		}
	}
});
test("a real undecided plan accepts only an independent, unique quote per extra authority", async () => {
	for (const document of [false, true])
		await trial(
			async (f) => {
				const folder = await f.projects.folders.register(owner, {
					root: "/trial/photo-board",
				});
				await prepareConsent(f, folder.id, document);
				const instruction = "実装を始めて";
				const evidence = "表示崩れの修正だけを委任";
				const proof = { id: "D1", evidence };
				for (const [sentence, delegations] of [
					[instruction, [proof]],
					[instruction + "。" + evidence + "。" + evidence, [proof]],
					[instruction + "。" + evidence, [proof, proof]],
					[instruction + "。" + evidence, [{ ...proof, id: "D3" }]],
					[instruction, [{ ...proof, evidence: instruction }]],
					[instruction, [{ ...proof, evidence: "実装" }]],
				] as const) {
					const rejected = await f.send(sentence, (d) => ({
						...change(d, "approve"),
						instruction,
						delegations,
					}));
					expect(rejected.status).toBe("failed");
					expect(f.failures.at(-1)?.reason).toBe("invalid_delegation");
					expect(f.accepted).toHaveLength(0);
				}
				const ok = await f.send(instruction + "。" + evidence, (d) => ({
					...change(d, "approve"),
					instruction,
					delegations: [proof],
				}));
				expect(ok.status).toBe("completed");
				expect(f.grants).toEqual([["D1"]]);
				expect(f.accepted).toHaveLength(1);
			},
			{ delegation: true, folderHost: trialFolders },
		);
});

test("same names cannot select a request, aliases keep their origin and a 31st request is still visible", () =>
	trial(async (f) => {
		const ids = [];
		for (let i = 0; i < 31; i++) {
			const requestId = crypto.randomUUID();
			await f.projects.stage(owner, {
				requestId,
				conversationId: "main",
				text: "要望の本文" + i,
			});
			const item = await f.projects.settleProject(owner, requestId, {
				title: i < 2 ? "写真館" : "店舗" + i,
			});
			ids.push(item.projectId);
		}
		await show(f, null, ids[0]);
		const o = {
			owner,
			conversationId: "main",
			publication: f.host.enabled()!,
			screen: f.screen,
			intakeId: crypto.randomUUID(),
		};
		const c = f.projects.consultations;
		const candidates = f.projectStore.read((db) => c.candidates(db, o, f.gate));
		const { schema, choices } = destinations(candidates, false);
		expect(choices.filter((c) => c.title === "写真館")).toHaveLength(2);
		expect(choices).toHaveLength(31);
		expect(JSON.stringify(choices)).not.toContain("要望の本文");
		const request = (target: string) =>
			schema.safeParse({
				destination: { kind: "request", target, evidence: "写真館" },
			}).success;
		expect(request(candidates.find((c) => c.selected)!.ref)).toBe(true);
		expect(request(candidates.find((c) => c.ambiguous)!.ref)).toBe(false);
		expect(
			schema.safeParse({
				destination: { kind: "continue", thread: candidates[0]!.ref },
			}).success,
		).toBe(false);
		const other = f.projectStore.read((db) =>
			c.candidates(db, { ...o, intakeId: crypto.randomUUID() }, f.gate),
		);
		expect(request(other[0]!.ref)).toBe(false);
	}));

test("the operation evidence is bounded by this utterance and extra references never become approval", () =>
	trial(async (f) => {
		f.pending.resolve();
		const initial = await f.send("写真館の撮影を計画", (data) => ({
			...change(data, "plan"),
			excerpts: ["写真館の撮影"],
		}));
		expect(initial.status).toBe("completed");
		const text =
			"選択中の案件の提示済み計画を了承します。実装を開始してください。";
		const bad = await f.send(text, (data, system) => {
			expect(system).not.toContain("materials は古い順");
			const op = change(data, "approve");
			const wire = consultationOutput(data, new Set(), 0);
			const approval = expect.objectContaining({
				properties: expect.objectContaining({
					actionRef: expect.objectContaining({ const: op.actionRef }),
					instruction: expect.objectContaining({ maxLength: text.length }),
				}),
			});
			expect(z.toJSONSchema(wire.schema)).toMatchObject({
				properties: { result: { anyOf: expect.arrayContaining([approval]) } },
			});
			expect(
				wire.schema.safeParse({ result: { ...op, instruction: text + " " } })
					.success,
			).toBe(false);
			expect(wire.schema.safeParse({ result: op }).success).toBe(true);
			return {
				...op,
				instruction:
					text +
					"inputRef: " +
					data.input.ref +
					", goalRef: " +
					data.goal!.ref +
					", basis: [" +
					data.input.ref +
					", " +
					data.version!.ref +
					"]",
			};
		});
		expect(bad.status).toBe("failed");
		expect(bad.projectEffect).toBe("none");
		expect(f.failures.at(-1)?.reason).toBe("quote_mismatch");
		expect(f.accepted).toHaveLength(0);
		const forged = await f.send(text, (d) => ({
			...change(d, "approve"),
			instruction: "作業を開始してください。",
		}));
		expect(forged.status).toBe("failed");
		expect(f.failures.at(-1)?.reason).toBe("quote_mismatch");
		expect(f.accepted).toHaveLength(0);
		const valid = await f.send(text, (d) => ({
			...change(d, "approve"),
			instruction: "実装を開始してください。",
		}));
		expect(valid.status).toBe("completed");
		expect(f.accepted).toHaveLength(1);
	}));

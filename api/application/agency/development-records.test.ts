import { expect, spyOn, test } from "bun:test";
import type { Database } from "bun:sqlite";
import {
	agencyRecords,
	commitReportInTransaction,
	createAgencyStatePort,
	developmentRecord,
	saveDevelopmentCorrection,
	saveDevelopmentRecord,
	type DevelopmentRecord,
} from "../../domains/dialogue";
import { agendaFixture } from "./always-on.fixture";
import { createAgendaScope } from "./always-on-scope";
import {
	controlDevelopment,
	currentReview,
	developmentContext,
	developmentOperations,
} from "./development-records";

test("a review follows its saved report and preview, and one user answer reserves one correction", async () => {
	let revision = "v1";
	let visible = true;
	const f = await agendaFixture({
		connectAssignments: true,
		routeWork: true,
		developmentPreview: (id, generation) =>
			id === "project-one" && generation === 1
				? { name: "色見本", revision, ready: visible }
				: null,
		harness: {
			structuredResponse(messages) {
				const input = JSON.parse(messages.at(-1)!.content);
				const change =
					input.user === "夜の本文はいいけど、ボタンに枠を付けて。"
						? "revise"
						: input.user === "昨日のボタン、もう少し控えめに。"
							? "continue"
							: undefined;
				if (!change) return;
				expect(input.conversationOperations.development[0]).toMatchObject({
					id: "d1",
					project: "色見本",
					work: "色の選択を追加しました。",
				});
				expect(input.conversationOperations.development[0].review?.state).toBe(
					change === "revise" ? "pending" : undefined,
				);
				return {
					decision: {
						development_update: {
							developmentId: "d1",
							change,
							authority: input.user,
							contextRefs: null,
							screenOnly: null,
						},
					},
				};
			},
		},
	});
	try {
		const c = createAgendaScope({
			deps: f.deps,
			id: "ao",
			epoch: 0,
			now: () => f.now,
			text: () => null,
			kick: () => {},
		});
		const deps = f.deps;
		await f.user("request-source", "ao", "色を選べるようにして。");
		await f.user("feedback-source", "ao", "ボタンが暗いので縁を付けて。");
		const captured = f.h.store.read((db) =>
			f.h.memory!.referenceInputs.captureInTransaction(db, {
				messageIds: ["request-source"],
			}),
		);
		expect(captured.complete).toBe(true);
		const record: DevelopmentRecord = {
			id: "note-one",
			conversationId: "ao",
			scope: c.scope,
			projectId: "project-one",
			generation: 1,
			at: f.now,
			origin: {
				itemId: "a1",
				toolchainId: "prototype.edit",
				revisionId: "toolchain:prototype.edit@1",
				title: "Works",
				references: [],
				source: {
					conversationId: "ao",
					messageId: "request-source",
					runId: "first",
					request: "色を選べるようにして。",
					digest: "fixture",
				},
			},
			request: "色を選べるようにして。",
			result: {
				requestId: "a1",
				resultRef: "note:note-one",
				resultRevision: "t1:0",
			},
			report: {
				version: 1,
				work: "色の選択を追加しました。",
				targetRevision: "v1",
				remaining: [],
				checks: [
					{
						scope: "型検査",
						status: "passed",
						source: "observed",
						evidenceRefs: ["build1"],
					},
				],
			},
			sources: [...captured.sources],
			review: {
				criterion: "暗い背景での見え方",
				instructions: "暗い色を選んでください。",
				state: "pending",
			},
		};
		const read = () =>
			f.h.store.read((db) => currentReview(deps, db, c, record.id));
		await f.h.store.write((db) => saveDevelopmentRecord(db, record));
		expect(read()).toBeNull();
		await f.h.store.write((db) =>
			commitReportInTransaction(
				db,
				{ conversationId: c.id, scope: c.scope, ref: record.result },
				"report-one",
			),
		);
		expect(read()?.view.name).toBe("色見本");
		const catalog = spyOn(deps.state!, "catalogInTransaction");
		expect(developmentOperations(deps, c)[0]?.project).toBe("色見本");
		expect(catalog).toHaveBeenCalledTimes(1);
		catalog.mockRestore();
		revision = "v2";
		expect(read()).toBeNull();
		revision = "v1";
		await f.h.store.write((db) =>
			saveDevelopmentRecord(db, {
				...record,
				review: { ...record.review!, deliveredBy: "review-one" },
			}),
		);
		let reservations = 0;
		const answer = () =>
			controlDevelopment({
				deps,
				c,
				ids: new Set(["note-one"]),
				arguments: JSON.stringify({
					id: "note-one",
					action: "revise",
					request: "選択中のボタンに縁を付ける",
				}),
				user: { id: "feedback-source", text: "ボタンが暗いので縁を付けて。" },
				runId: "followup",
				assign(_db: Database, request) {
					reservations++;
					expect(request.details?.inputs?.projectName).toBe("色見本");
					expect(request.references).toEqual([
						expect.objectContaining({
							ref: "eumenes://prototype/project-one",
							id: "project-one",
							revision: new Date(1).toISOString(),
						}),
					]);
					expect(request.basisRefs).toEqual(["request-source"]);
					expect(request.basisInputs).toEqual(captured.sources);
					return { status: "accepted", id: "a2" };
				},
			});
		revision = "v2";
		expect((await answer()).content).toBe(
			"refused: development_preview_changed",
		);
		expect(reservations).toBe(0);
		revision = "v1";
		expect((await answer()).content).toBe("accepted: a2");
		expect((await answer()).content).toBe("accepted: a2");
		expect(reservations).toBe(1);
		const restored = createAgendaScope({
			deps: f.deps,
			id: c.id,
			epoch: c.epoch,
			now: () => f.now,
			text: () => null,
			kick: () => {},
		});
		expect(
			developmentContext(deps, { ...restored, scope: c.scope })[0]?.review
				?.state,
		).toBe("revision_requested");
		expect(developmentContext(deps, { ...restored, id: "other" })).toEqual([]);
		const ids = new Set<string>();
		const lookup = (args: object) =>
			controlDevelopment({
				deps,
				c: { ...restored, scope: c.scope },
				ids,
				arguments: JSON.stringify(args),
				runId: "read-history",
				assign: () => {
					throw new Error("read_only");
				},
			});
		expect(
			(await lookup({ action: "search", request: "色の選択を追加" })).content,
		).toContain("project-one");
		expect(
			(await lookup({ action: "lookup", id: "note-one" })).content,
		).toContain("ボタンが暗いので縁を付けて。");
		await f.start();
		const liveScope = f.h.store.read(
			(db) =>
				agencyRecords(db).find((row) => row.conversationId === c.id)!.scope,
		);
		await f.h.store.write((db) =>
			saveDevelopmentRecord(db, {
				...record,
				scope: liveScope,
				review: { ...record.review!, deliveredBy: "review-one" },
			}),
		);
		const stored = () =>
			f.h.store.read((db) => developmentRecord(db, c.id, record.id))!;
		const say = async (text: string) => {
			const run = await f.h.dialogue.submit({
				conversationId: c.id,
				requestId: crypto.randomUUID(),
				text,
			});
			expect((await f.h.dialogue.waitForTerminal(run.id))?.status).toBe(
				"completed",
			);
			return { run, answer: f.h.dialogue.answerText(run.id) };
		};
		visible = false;
		const correction = "夜の本文はいいけど、ボタンに枠を付けて。";
		const accepted = await say(correction);
		expect(accepted.answer).toContain("同じ作品の修正依頼を受け付けました");
		expect(stored().review).toMatchObject({
			state: "revision_requested",
			answer: {
				messageId: accepted.run.inputMessageId,
				text: correction,
				assignmentId: expect.any(String),
			},
		});
		await f.restart();
		revision = "v2";
		const resumed = await say("昨日のボタン、もう少し控えめに。");
		expect(resumed.answer).toContain("前回の開発記録を引き継いで");
		expect(stored().followups?.[resumed.run.inputMessageId]).toEqual(
			expect.any(String),
		);
		expect(stored().review?.answer?.text).toBe(correction);
		const cancelled: string[] = [];
		const port = createAgencyStatePort({
			now: () => f.now,
			cancelDevelopmentCorrection: (_db, id) => {
				cancelled.push(id);
			},
		});
		await f.h.store.write((db) => {
			saveDevelopmentCorrection(db, {
				attemptId: "pending-adjustment",
				rootId: "parent",
				conversationId: c.id,
				scope: c.scope,
				originId: "request-source",
				instructionId: "feedback-source",
			});
			port.forgetInTransaction(db, {
				messageIds: ["request-source"],
				itemIds: [],
			});
		});
		expect(cancelled).toEqual(["pending-adjustment"]);
		expect(
			f.h.store.read((db) => developmentRecord(db, c.id, record.id)),
		).toBeNull();
	} finally {
		await f.close();
	}
});

test("resuming repository supervision uses the new message once and keeps old permissions in history only", async () => {
	const f = await agendaFixture({ connectAssignments: true, routeWork: true });
	try {
		const deps = f.deps;
		const c = createAgendaScope({
			deps,
			id: "ao",
			epoch: 0,
			now: () => f.now,
			text: () => null,
			kick: () => {},
		});
		const previous = "境界条件を編集して試験して。";
		const user = { id: "resume", text: "昨日の未解決点を読むだけで。" };
		await f.user("earlier", c.id, previous);
		await f.user(user.id, c.id, user.text);
		const captured = f.h.store.read((db) =>
			f.h.memory!.referenceInputs.captureInTransaction(db, {
				messageIds: ["earlier"],
			}),
		);
		const toolchainId = "development-supervision.request";
		const id = "boundary-note";
		await f.h.store.write((db) =>
			saveDevelopmentRecord(db, {
				id,
				conversationId: c.id,
				scope: c.scope,
				projectId: "repo",
				at: f.now,
				origin: {
					itemId: "a1",
					toolchainId,
					revisionId: "toolchain:" + toolchainId + "@1",
					title: "開発監督",
					references: [],
					source: {
						conversationId: c.id,
						messageId: "earlier",
						runId: "prior",
						request: previous,
						digest: "fixture",
					},
				},
				request: previous,
				result: {
					requestId: "a1",
					resultRef: "note:" + id,
					resultRevision: "t1:0",
				},
				report: {
					version: 1,
					work: "時刻の比較を変更",
					targetRevision: null,
					remaining: ["終端の確認待ち"],
					checks: [
						{
							scope: "回帰",
							status: "unknown",
							source: "unavailable",
							evidenceRefs: [],
						},
					],
				},
				sources: [...captured.sources],
			}),
		);
		const catalog = spyOn(deps.state!, "catalogInTransaction");
		expect(developmentOperations(deps, c)[0]?.work).toContain("終端の確認待ち");
		expect(developmentOperations(deps, { ...c, id: "other" })).toEqual([]);
		expect(catalog).not.toHaveBeenCalled();
		catalog.mockRestore();
		let count = 0;
		const resume = () =>
			controlDevelopment({
				deps,
				c,
				ids: new Set([id]),
				user,
				runId: "current",
				arguments: JSON.stringify({
					id,
					action: "continue",
					request: user.text,
				}),
				assign(_db, request) {
					count++;
					expect(request.toolchainId).toBe(toolchainId);
					expect(request.source).toMatchObject({
						messageId: user.id,
						request: user.text,
					});
					expect(request.request).toContain("終端の確認待ち");
					expect(request.basisRefs).toEqual(["earlier"]);
					expect(request.references).toEqual([]);
					return { status: "accepted", id: "a2" };
				},
			});
		expect((await resume()).content).toBe("accepted: a2");
		expect((await resume()).content).toBe("accepted: a2");
		expect(count).toBe(1);
	} finally {
		await f.close();
	}
});

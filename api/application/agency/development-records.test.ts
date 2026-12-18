import { expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import {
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
} from "./development-records";

test("a review follows its saved report and preview, and one user answer reserves one correction", async () => {
	const f = await agendaFixture();
	try {
		let revision = "v1";
		const c = createAgendaScope({
			deps: f.deps,
			id: "ao",
			epoch: 0,
			now: () => f.now,
			text: () => null,
			kick: () => {},
		});
		const deps = {
			...f.deps,
			developmentPreview: (id: string, generation: number) =>
				id === "project-one" && generation === 1
					? { name: "色見本", revision, ready: true }
					: null,
		};
		await f.user("request-source", "ao", "色を選べるようにして。");
		await f.user("feedback-source", "ao", "ボタンが暗いので縁を付けて。");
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
			sources: ["request-source"],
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
					expect(request.basisRefs).toContain("request-source");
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
		expect((await answer()).content).toBe("recorded: revision_requested");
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

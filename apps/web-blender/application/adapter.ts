import type { Database } from "bun:sqlite";
import { z } from "zod";
import type {
	AppDialogue,
	ModelArchive,
	RecordObservedResult,
} from "../../contracts";
import type { SqliteStore } from "../../../api/infrastructure/sqlite";
import type {
	DomainAdapter,
	AdapterResult,
	ScreenReport,
	InputAdapter,
} from "../../../api/domains/tool-runtime";
import type { QueueService } from "../../../api/domains/queue";
import * as domain from "../domain";
import { adapterRef, resourceUri } from "./resource";
import { feedFor, remoteError } from "./client";

const artifact = "artifact:web-blender.workspace@2";
const studioScreen = (ref?: string) =>
	ref === artifact || ref === "artifact:web-blender.workspace@1";
const kind = "web-blender.operation";
export const describeBlender = () => ({
	owner: "web-blender",
	operations: new Map([
		[
			"web-blender.project",
			{ effect: "write", inputSchemaRef: "builtin:blenderProject" },
		],
		[
			"web-blender.propose-model",
			{ effect: "write", inputSchemaRef: "builtin:blenderProposeV2" },
		],
		[
			"web-blender.read",
			{ effect: "read", inputSchemaRef: "builtin:emptyInput" },
		],
		[
			"web-blender.propose",
			{ effect: "write", inputSchemaRef: "builtin:blenderPropose" },
		],
		[
			"web-blender.inspect",
			{ effect: "read", inputSchemaRef: "builtin:blenderCandidate" },
		],
		[
			"web-blender.cancel",
			{ effect: "write", inputSchemaRef: "builtin:blenderCandidate" },
		],
		[
			"web-blender.review",
			{ effect: "write", inputSchemaRef: "builtin:blenderReview" },
		],
		[
			"web-blender.manual",
			{ effect: "write", inputSchemaRef: "builtin:blenderManual" },
		],
	] as const),
	queries: new Set(["query:web-blender.scene@1"]),
	projections: new Set<string>(),
	inputAdapters: new Map<string, InputAdapter>([
		[
			"input:web-blender.project@1",
			({ baseRevision, version, draft, ...rest }) => ({
				ok: true,
				value: {
					...rest,
					baseRevision: Number(baseRevision),
					...(version ? { version: Number(version) } : {}),
					...(draft ? { draft: draft === "true" } : {}),
				},
			}),
		],
		[
			"input:web-blender.manual@1",
			({ baseRevision, x, y, z, ...rest }) => ({
				ok: true,
				value: {
					...rest,
					baseRevision: Number(baseRevision),
					values: [Number(x), Number(y), Number(z)],
				},
			}),
		],
		[
			"input:web-blender.review@1",
			({ baseRevision, hash, ...rest }) => ({
				ok: true,
				value: {
					...rest,
					baseRevision: Number(baseRevision),
					hash: hash || null,
				},
			}),
		],
	]),
	availability: "availability:web-blender@1",
});

function receipt(id: string, value: unknown, replay = false): AdapterResult {
	return {
		receipt: value,
		receiptRef: {
			owner: "web-blender",
			operationId: id,
			digest: new Bun.CryptoHasher("sha256")
				.update(JSON.stringify(value))
				.digest("hex"),
		},
		resultRefs: [],
		replay,
		answerContext: value,
	};
}
type Ports = {
	models?: ModelArchive;
	recordObservedResult?: RecordObservedResult;
	store?: SqliteStore;
	queue?: QueueService;
	dialogue?: () => AppDialogue | undefined;
};
function registerJobs(
	queue: QueueService,
	store: SqliteStore,
	feed: ReturnType<typeof feedFor>,
	dialogue: Ports["dialogue"],
	record?: RecordObservedResult,
) {
	const live = (id: string) => dialogue?.()?.screenOf(id);
	const active = (job: domain.Job) => {
		const screen = live(job.conversationId);
		return (
			!!screen &&
			studioScreen(screen.artifactRevisionId) &&
			screen.viewport?.viewId === job.viewId &&
			screen.viewport.sceneId === job.sceneId &&
			!screen.viewport.archived
		);
	};

	queue.registerHandler<{ id: string }, domain.Job, domain.Outcome>({
		kind,
		payloadVersions: [1],
		schema: z.strictObject({ id: z.uuid() }),
		recovery: "replay_safe",
		prepareInTransaction(db, { payload }) {
			const record = domain.readJob(db, payload.id);
			if (!record || record.outcome.status !== "queued")
				return { status: "stale", reason: "already_finished" };
			return { status: "ready", input: record.job };
		},
		async execute(job, { signal }) {
			try {
				return await feed.client.execute(
					job,
					signal,
					() =>
						active(job) &&
						(!job.workRef ||
							store.read((db) => !!domain.work(db, job.workRef!))),
				);
			} catch (error) {
				throw Error(remoteError(error));
			}
		},
		classify: (e) =>
			remoteError(e) === "studio_unavailable" ? "retry" : "fail",
		settleInTransaction(db, claim, job, outcome) {
			if (outcome.type === "retry") return "applied";
			const value: domain.Outcome =
				outcome.type === "success"
					? outcome.result
					: {
							status: "failed",
							error:
								"errorCode" in outcome
									? outcome.errorCode
									: "studio_unavailable",
						};
			if (!domain.settle(db, claim.payload.id, value)) return "applied";
			if (
				job &&
				value.projectId &&
				((value.status === "adopted" && value.revision) ||
					value.status === "deleted") &&
				job.proposal?.change.type !== "openProject"
			) {
				record?.(
					db,
					domain.modelMemory(
						`${job.sceneId}-${value.projectId}`,
						value.revision ?? job.revision + 1,
						value,
					),
				);
			}
			if (job && active(job)) {
				const screen = live(job.conversationId);
				const saved = value.status === "adopted" && value.revision;
				const notice = saved
					? `Web Blender で利用者が変更を採用し r${saved} に保存しました。`
					: value.status === "renamed"
						? "作品名を変更しました。"
						: value.status === "deleted"
							? "作品を一覧から削除しました。"
							: value.status === "ready"
								? "Web Blender の候補の検査が通りました。画面で比較できます。まだ保存していません。"
								: value.status === "invalid" || value.status === "failed"
									? "Web Blender の候補を適用できませんでした。画面の検査結果を確認できます。"
									: "Web Blender の候補を取り下げました。";
				try {
					db.transaction(() =>
						dialogue?.()?.notifyInTransaction(db, {
							conversationId: job.conversationId,
							requestId: `web-blender:${job.id}`,
							screen,
							text: notice,
							...(saved
								? { resource: resourceUri(`${job.sceneId}-${saved}`) }
								: {}),
						}),
					)();
				} catch {
					/* A closed conversation must not roll back a remote receipt. */
				}
			}
			return "applied";
		},
		cancelInTransaction(db, { payload }) {
			domain.settle(db, payload.id, { status: "cancelled" });
		},
		afterCommit() {
			feed.changed();
			queue.wake();
		},
	});
}
export function createBlenderAdapter({
	store,
	queue,
	dialogue,
	models,
	recordObservedResult,
}: Ports): DomainAdapter {
	const feed = store && feedFor(store);
	const latest = () => feed?.latest();

	const matching = (scene: domain.Snapshot, screen?: ScreenReport) => {
		if (
			screen?.phase !== "ready" ||
			screen.contentRevision !== scene.revision ||
			screen.viewport?.sceneId !== scene.sceneId ||
			screen.viewport.archived
		)
			throw Error("revision_conflict");
		return domain.focusId(scene, screen.focus);
	};
	function state(db: Database, id: string) {
		const row = domain.work(db, id);
		if (!row) return null;
		const scene = latest()?.scene;
		return {
			workRef: id,
			savedRef: null,
			dirty: false,
			busy: !!row.run,
			revision: scene?.revision ?? 1,
			label: "Web Blender",
			current: scene
				? {
						...domain.facts(scene),
						recent: domain.recent(db, scene.sceneId, scene.projectId),
						versions: latest()?.versions?.slice(0, 10),
					}
				: { status: "offline" },
		};
	}
	if (queue && store && feed)
		registerJobs(queue, store, feed, dialogue, recordObservedResult);
	return {
		ref: adapterRef,
		describe: describeBlender,
		availableInTransaction: () => !!feed && !!queue,
		session: {
			openInTransaction(db, { sessionId, targetRef }) {
				if (targetRef) throw Error("target_not_found");
				domain.open(db, sessionId);
				return state(db, sessionId)!;
			},
			hasTargetInTransaction: () => false,
			stateInTransaction: state,
			beginTurnInTransaction: domain.begin,
			endTurnInTransaction: domain.endTurn,
			endInTransaction: domain.close,
			reportInTransaction: () =>
				latest()
					? `Web Blender r${latest()!.scene.revision}`
					: "Web Blender 未接続",
		},
		screenFactsInTransaction(_db, screen) {
			const scene = latest()?.scene;
			if (!scene)
				return ["Web Blender 未接続。画面を開いて接続を確認してください。"];
			try {
				const id = matching(scene, screen);
				const view = screen.viewport!;
				return [
					`Web Blender r${scene.revision} / 選択 ${screen.focus ?? "なし"} ${id ?? ""}`,
					`送信時のカメラ mm（Z上）位置 ${view.position.join(",")} 注視点 ${view.target.join(",")} 画面右の単位ベクトル ${view.right.join(",")}`,
				];
			} catch {
				return [
					"現行版の描画を確認できません。現行版に戻ってから依頼してください。",
				];
			}
		},
		snapshotInTransaction: () => ({}),
		sourceInTransaction(db, query) {
			if (query !== "query:web-blender.scene@1") return null;
			const snapshot = latest();
			return {
				revision: snapshot?.scene.revision ?? 0,
				data: snapshot
					? {
							...snapshot,
							candidates: snapshot.candidates.filter(
								(c) => !domain.importFor(db, snapshot.scene.sceneId, c.id),
							),
							operations: domain.recent(db, snapshot.scene.sceneId),
							saved: domain
								.listSaved(db)
								.filter(
									(row) =>
										row.sceneId === snapshot.scene.sceneId &&
										(!snapshot.versions ||
											snapshot.versions.some(
												(v) => v.revision === row.revision,
											)),
								)
								.slice(0, 30),
						}
					: null,
			};
		},
		targetInput: () => ({}),
		async prepareSpecialistRead(input, signal) {
			if (input.operationName !== "web-blender.inspect" || !feed) return;
			const scene = latest()?.scene;
			const { id } = domain.blenderCandidate.parse(input.input);
			const job = store?.read((db) => domain.readJob(db, id));
			if (
				!scene ||
				job?.job.workRef !== input.origin.workRef ||
				scene.sceneId !== job.job.sceneId
			)
				throw Error("candidate_missing");
			for (let i = 0; i < 60; i++) {
				signal.throwIfAborted();
				if (
					store?.read((db) => domain.readJob(db, id))?.outcome.status !==
					"queued"
				)
					break;
				await Bun.sleep(50);
			}
			return feed.client.inspect(scene.sceneId, id, signal);
		},
		invokeInTransaction: createInvoker(
			{ queue, models, recordObservedResult, dialogue },
			latest,
			matching,
		),
		readInTransaction(db, id) {
			const result = domain.readJob(db, id);
			return result
				? receipt(
						id,
						{
							id,
							candidateId: result.job.candidateId,
							revision: result.job.revision,
							...result.outcome,
						},
						true,
					)
				: null;
		},
		afterCommit() {
			queue?.wake();
			feed?.changed();
		},
	};
}

function createInvoker(
	{ queue, models, recordObservedResult, dialogue }: Ports,
	latest: () => domain.Live | undefined,
	matching: (scene: domain.Snapshot, screen?: ScreenReport) => string | null,
): DomainAdapter["invokeInTransaction"] {
	const live = (id: string) => dialogue?.()?.screenOf(id);
	return function (db, { origin, operationName, input, requestId, prepared }) {
		const snapshot = latest();
		if (!snapshot || !queue) throw Error("studio_unavailable");
		const { scene } = snapshot;
		const conversationId = origin.conversationId;
		if (!conversationId) throw Error("screen_closed");
		const now = live(conversationId);
		if (
			!now ||
			!studioScreen(now.artifactRevisionId) ||
			!now.viewport ||
			now.viewport.archived
		)
			throw Error("screen_closed");
		const common = {
			id: requestId,
			projectId: scene.projectId,
			sceneId: scene.sceneId,
			revision: scene.revision,
			conversationId,
			viewId: now.viewport.viewId,
			candidateId: requestId,
		};
		let job: domain.Job;
		if (origin.kind === "specialist") {
			if (
				origin.sessionId !== origin.workRef ||
				domain.work(db, origin.workRef)?.run !== origin.runId
			)
				throw Error("work_busy");
			const screen = origin.screen;
			if (
				screen?.viewport?.viewId !== now.viewport.viewId ||
				now.viewport.sceneId !== scene.sceneId
			)
				throw Error("screen_closed");
			const selectedId = matching(scene, screen);
			if (operationName === "web-blender.read")
				return receipt(requestId, {
					...domain.facts(scene),
					versions: snapshot.versions?.slice(0, 10),
					selectedId,
					viewport: screen.viewport,
					candidates: snapshot.candidates.filter(
						(c) => !domain.importFor(db, scene.sceneId, c.id),
					),
				});
			if (
				operationName === "web-blender.propose" ||
				operationName === "web-blender.propose-model"
			) {
				if (screen.viewport.comparing) throw Error("comparison_active");
				const proposal = domain.prepareProposal(scene, selectedId, input);
				if (
					proposal.change.type === "createProject" &&
					(!snapshot.projects || operationName !== "web-blender.propose-model")
				)
					throw Error("studio_unavailable");
				job = {
					...common,
					operation: "propose",
					workRef: origin.workRef,
					selectedId:
						proposal.change.type === "createProject" ? null : selectedId,
					proposal,
				};
			} else {
				const { id } = domain.blenderCandidate.parse(input);
				const prior = domain.readJob(db, id)?.job;
				if (
					!prior ||
					prior.workRef !== origin.workRef ||
					prior.sceneId !== scene.sceneId ||
					prior.operation !== "propose"
				)
					throw Error("candidate_missing");
				if (operationName === "web-blender.inspect") {
					const item = domain.candidate.parse(prepared);
					if (item.id !== id) throw Error("candidate_missing");
					return receipt(requestId, {
						id,
						status: item.status,
						baseRevision: item.baseRevision,
						checks: item.report?.checks,
						isolated: item.report?.isolated,
						contacts: item.report?.contacts?.slice(0, 64),
						size: item.report && domain.extent(item.report),
						findings: item.report?.findings?.slice(0, 8),
						differences: item.differences,
						outsideScope: item.outsideScope,
						error: item.error,
					});
				}
				if (operationName !== "web-blender.cancel")
					throw Error("capability_unavailable");
				job = {
					...common,
					workRef: origin.workRef,
					selectedId,
					candidateId: id,
					operation: "cancel",
				};
			}
		} else if (
			origin.kind === "ui" &&
			operationName === "web-blender.project"
		) {
			const command = domain.blenderProject.parse(input);
			if (
				now.artifactRevisionId !== artifact ||
				now.viewport.comparing ||
				now.phase !== "ready" ||
				now.contentRevision !== scene.revision ||
				command.baseRevision !== scene.revision ||
				command.sceneId !== scene.sceneId ||
				command.viewId !== common.viewId ||
				now.viewport.sceneId !== scene.sceneId
			)
				throw Error("revision_conflict");
			const part = domain.libraryJob(
				db,
				snapshot,
				input,
				() => models?.list(db, conversationId) ?? [],
				(id, v, draft) =>
					models?.read(db, conversationId, id, v, draft) ?? null,
			);
			if ("local" in part) {
				if (part.local.status === "deleted" && command.id)
					recordObservedResult?.(
						db,
						domain.modelMemory(
							command.id,
							(command.version ?? 0) + 1,
							part.local,
						),
					);
				return receipt(requestId, part.local);
			}
			job = { ...common, ...part };
		} else if (origin.kind === "ui") {
			const isManual = operationName === "web-blender.manual";
			if (!isManual && operationName !== "web-blender.review")
				throw Error("capability_unavailable");
			const command = isManual
				? domain.blenderManual.parse(input)
				: domain.blenderReview.parse(input);
			if (
				scene.revision !== command.baseRevision ||
				scene.sceneId !== command.sceneId ||
				command.viewId !== common.viewId ||
				now.viewport.sceneId !== command.sceneId
			)
				throw Error("revision_conflict");
			if ("decision" in command) {
				const submitted = domain.readJob(db, command.id)?.job;
				if (submitted?.legacy && submitted.conversationId !== conversationId)
					throw Error("candidate_missing");
				if (submitted?.legacy && command.decision === "adopt") {
					const old = submitted.legacy;
					const stored = models?.read(
						db,
						conversationId,
						old.id,
						old.version,
						old.draft,
					);
					if (
						!stored ||
						!domain
							.legacyList(
								db,
								scene.sceneId,
								models?.list(db, conversationId) ?? [],
							)
							.some((entry) => entry.id === old.id)
					)
						throw Error("revision_conflict");
				}
				const candidate = snapshot.candidates.find((c) => c.id === command.id);
				if (!candidate) throw Error("candidate_missing");
				if (
					command.decision === "adopt" &&
					(!now.viewport.comparing ||
						!command.hash ||
						candidate.baseRevision !== scene.revision ||
						candidate.status !== "ready")
				)
					throw Error("revision_conflict");
				job = {
					...common,
					operation: command.decision,
					selectedId: candidate.selectedId,
					candidateId: command.id,
					hash: command.hash,
				};
			} else {
				job = {
					...common,
					operation: "manual",
					selectedId: command.selectedId,
					proposal: domain.manual(scene, command),
				};
			}
		} else throw Error("capability_unavailable");
		const replay = domain.accept(db, job);
		if (!replay)
			queue.enqueueInTransaction(db, {
				kind,
				scope: "web-blender",
				dedupeKey: `web-blender:${requestId}`,
				subjectRef: conversationId,
				lane: "interactive",
				concurrencyKey: `web-blender:${requestId}`,
				maxAttempts: 3,
				payload: { id: requestId },
			});
		return receipt(
			requestId,
			{
				id: requestId,
				candidateId: job.candidateId,
				revision: scene.revision,
				status: domain.readJob(db, requestId)!.outcome.status,
			},
			replay,
		);
	};
}

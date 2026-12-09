import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { ConversationService } from "../../domains/conversation";
import type { InferencePort } from "../../domains/inference";
import type { MemoryService } from "../../domains/memory";
import {
	createPersonModels,
	createPersonModelSession,
	createPersonReplays,
	createPersonEvaluations,
	enqueueCapture,
	insertOperationReceipt,
	operationReceipt,
	registerCaptureJobs,
	registerReplayJobs,
} from "../../domains/person-model";
import type { QueueService } from "../../domains/queue";
import {
	formatResourceUri,
	RESOURCE_LABEL_MAX,
	type ResourceAdapter,
} from "../../domains/resources";
import type { SqliteStore } from "../../infrastructure/sqlite";
import {
	createPersonModelAdapter,
	PERSON_MODEL_ADAPTER,
	PERSON_MODEL_RESULT_SOURCE,
} from "./adapter";

const FORGET_RESULT = "person-model.forget-shared-result";
function forgetResult(
	memory: MemoryService,
	db: Database,
	resultId: string,
): boolean {
	db.exec("SAVEPOINT person_model_forget_result");
	try {
		const itemIds = memory
			.observedResultItemsInTransaction(db, PERSON_MODEL_RESULT_SOURCE)
			.filter((item) => item.resultId === resultId)
			.map(({ itemId }) => itemId);
		if (itemIds.length)
			memory.forgetInTransaction(db, {
				conversationId: "main",
				itemIds,
				messageIds: [],
			});
		db.exec("RELEASE person_model_forget_result");
		return true;
	} catch {
		db.exec("ROLLBACK TO person_model_forget_result");
		db.exec("RELEASE person_model_forget_result");
		return false;
	}
}

export function buildPersonModelHost(deps: {
	store: SqliteStore;
	conversation: ConversationService;
	memory: MemoryService;
	inference: InferencePort;
	queue: QueueService;
	uiScope: string;
}) {
	const { conversation, memory, inference, queue, store, uiScope } = deps;
	const { principal, scopeKey } = conversation.ownerScope();
	const now = () => new Date().toISOString();
	const source = (db: Database, id: string) => {
		const found = conversation.sourceInTransaction(db, id);
		if (
			found.state !== "available" ||
			memory.isSourceRevokedInTransaction(db, id)
		)
			return null;
		const { conversationId, role, text, createdAt } = found.message;
		return {
			id,
			revision: found.revision,
			conversationId,
			role,
			text,
			createdAt,
			scope: found.scopeKey,
			principal: found.principal,
		};
	};
	const common: import("../../domains/person-model").ModelDeps & {
		queue: QueueService;
		inference: InferencePort;
	} = {
		owner: { principal, scope: scopeKey },
		now,
		source,
		queue,
		inference,
		updatePublication(db, change) {
			if (change.removed) {
				memory.invalidateObservedResultInTransaction(db);
				if (!forgetResult(memory, db, change.removed))
					queue.enqueueInTransaction(db, {
						scope: "person-model",
						kind: FORGET_RESULT,
						dedupeKey: `forget-result:${change.removed}`,
						payload: { id: change.removed },
						lane: "background",
						maxAttempts: 8,
					});
			}
			if (change.active)
				memory.recordObservedResultInTransaction(db, {
					source: PERSON_MODEL_RESULT_SOURCE,
					...change.active,
					text: "人物モデルの確認版を保存した。",
				});
		},
	};
	const models = createPersonModels(common);
	const replays = createPersonReplays(common);
	const evaluations = createPersonEvaluations(common);
	registerCaptureJobs(common);
	registerReplayJobs(common);
	queue.registerHandler({
		kind: FORGET_RESULT,
		payloadVersions: [1],
		schema: z.strictObject({ id: z.uuid() }),
		recovery: "replay_safe",
		prepareInTransaction: (db, claim) => ({
			status: "ready",
			input: forgetResult(memory, db, claim.payload.id),
		}),
		async execute(forgotten) {
			if (!forgotten) throw new Error("memory_unavailable");
			return true;
		},
		classify: () => "retry",
		settleInTransaction: () => "applied",
		cancelInTransaction() {},
	});
	memory.registerForgetPurge(
		(db, purge) => {
			for (const id of purge.derived?.personModelPublicationIds ?? [])
				models.forgetPublicationInTransaction(db, id);
		},
		(db, input) => ({
			personModelPublicationIds: input.itemIds.length
				? memory
						.observedResultItemsInTransaction(db, PERSON_MODEL_RESULT_SOURCE)
						.filter(({ itemId }) => input.itemIds.includes(itemId))
						.map(({ resultId }) => resultId)
				: [],
		}),
	);
	const session = createPersonModelSession({
		...common,
		enqueueCapture: (db, row, revision) =>
			enqueueCapture(queue, db, row, revision),
	});
	const adapter = createPersonModelAdapter({
		models,
		replays,
		evaluations,
		session,
		uiScope,
		available: () =>
			!!inference.captureUserControlInTransaction &&
			!!inference.captureBackgroundControlInTransaction &&
			!!inference.executeControl,
		receipt: (db, id) => operationReceipt(db, uiScope, id),
		saveReceipt: (db, id, receipt) =>
			insertOperationReceipt(db, uiScope, id, receipt),
	});
	const kind = "person.model";
	const refOf = (
		id: string,
		publication: NonNullable<
			ReturnType<
				ReturnType<typeof createPersonModels>["publicationInTransaction"]
			>
		>,
	) => ({
		uri: formatResourceUri(kind, id),
		kind,
		label: [...publication.name].slice(0, RESOURCE_LABEL_MAX).join(""),
		createdAt: publication.savedAt,
	});
	const resource: ResourceAdapter = {
		kind,
		fromResultInTransaction(db, result) {
			const id = (result as { publicationId?: unknown } | null)?.publicationId;
			const publication =
				typeof id === "string" ? models.publicationInTransaction(db, id) : null;
			return publication ? [refOf(id as string, publication)] : [];
		},
		getInTransaction(db, id) {
			const publication = models.publicationInTransaction(db, id);
			return publication
				? {
						...refOf(id, publication),
						adapterRef: PERSON_MODEL_ADAPTER,
						targetRef: publication.modelId,
						actions: ["open"],
						preview: `版${publication.version}`,
					}
				: null;
		},
		async search(query) {
			return store.read((db) =>
				models
					.publicationIdsInTransaction(db)
					.flatMap((id) => {
						const publication = models.publicationInTransaction(db, id);
						if (
							!publication ||
							(query.since &&
								Date.parse(query.since) > Date.parse(publication.savedAt)) ||
							(query.until &&
								Date.parse(query.until) < Date.parse(publication.savedAt)) ||
							(query.text && !publication.name.includes(query.text))
						)
							return [];
						return [refOf(id, publication)];
					})
					.slice(0, query.limit),
			);
		},
		async read() {
			throw new Error("resource_action_forbidden");
		},
	};
	return {
		adapter,
		resource,
		publicationVisible: (db: Database, id: string) =>
			!!models.publicationInTransaction(db, id),
	};
}

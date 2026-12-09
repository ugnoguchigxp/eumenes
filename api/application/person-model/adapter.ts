import type { Database } from "bun:sqlite";
import { z } from "zod";
import { sha256Hex } from "../../infrastructure/digest";
import type { DomainAdapter } from "../../domains/tool-runtime";
import {
	createPersonModels,
	createPersonModelSession,
	createPersonReplays,
	createPersonEvaluations,
} from "../../domains/person-model";
import {
	modelRef,
	revision,
	selectedPath,
} from "../../domains/person-model/contracts";
import {
	baselineAnswer,
	evaluationFreeze,
	evaluationPlan,
	evaluationRating,
} from "../../domains/person-model/contracts/evaluation";

export const PERSON_MODEL_ADAPTER = "adapter:person-model@1";
export const PERSON_MODEL_RESULT_SOURCE = "person-model";
export const PERSON_MODEL_QUERY = "query:person-model.workspace@1";
const availability = "availability:person-model@1";
const prefix = "person-model.";
const inputAdapter = "input:person-model.form@1";
const topics = z.array(z.string().trim().min(1).max(300)).min(1).max(12);
const modelEdit = { expectedRevision: revision, generation: revision };
const evaluationEdit = { evaluationRevision: revision };
const key = z.string().min(1).max(64);
const json = z.string().min(1).max(64_000);
const operations = {
	create: z.strictObject({ name: z.string().trim().min(1).max(120), topics }),
	capture: z.strictObject({
		...modelEdit,
		state: z.enum(["start", "pause", "withdraw"]),
		topics: topics.optional(),
	}),
	discard: z.strictObject(modelEdit),
	correct: z.strictObject({
		...modelEdit,
		treeId: z.string().min(1).max(64),
		nodeId: z.string().min(1).max(64),
		field: z.enum(["focus", "condition", "ask", "response", "reason"]),
		text: z.string().trim().min(1).max(1200),
	}),
	"reopen-topic": z.strictObject({
		...modelEdit,
		topic: z.string().min(1).max(300),
	}),
	save: z.strictObject({
		...modelEdit,
		selection: z.array(selectedPath).min(1).max(12),
	}),
	permit: z.strictObject({
		...modelEdit,
		version: revision,
		allow: z.boolean(),
	}),
	share: z.strictObject({ ...modelEdit, version: revision }),
	unshare: z.strictObject(modelEdit),
	delete: z.strictObject(modelEdit),
	replay: z.strictObject({ ...modelEdit, version: revision }),
	send: z.strictObject({
		replayId: modelRef,
		expectedTurn: revision,
		text: z.string().trim().min(1).max(8000),
	}),
	cancel: z.strictObject({ replayId: modelRef, turnId: modelRef }),
	"eval-plan": z.strictObject({ expectedRevision: revision, plan: json }),
	"eval-freeze": z.strictObject({ ...evaluationEdit, interview: json }),
	"eval-baseline": z.strictObject({
		...evaluationEdit,
		caseId: key,
		answer: json,
	}),
	"eval-launch": z.strictObject({
		...evaluationEdit,
		version: revision,
		changedPairs: json,
		verifiedHoldout: z.boolean(),
	}),
	"eval-clue": z.strictObject({
		...evaluationEdit,
		trialId: modelRef,
		clueId: z.string().max(64),
	}),
	"eval-blind": z.strictObject(evaluationEdit),
	"eval-rate": z.strictObject({
		...evaluationEdit,
		trialId: modelRef,
		rating: json,
	}),
	"eval-audit": z.strictObject({
		...evaluationEdit,
		trialId: modelRef,
		grounded: z.boolean(),
	}),
};
type Operation = keyof typeof operations;
export const personModelDomainSchemas = {
	"domain:person-model.action@1": z.record(z.string(), z.unknown()),
	"domain:person-model.receipt@1": z.object({
		modelId: modelRef,
		replayId: modelRef.optional(),
	}),
};
export function describePersonModelAdapter() {
	return {
		owner: "person-model",
		availability,
		operations: new Map<
			string,
			{ inputSchemaRef: string; effect: "write" | "read" }
		>([
			...Object.keys(operations).map(
				(name) =>
					[
						prefix + name,
						{
							inputSchemaRef: "domain:person-model.action@1",
							effect: "write" as const,
						},
					] as const,
			),
			[
				prefix + "status",
				{ inputSchemaRef: "builtin:emptyInput", effect: "read" },
			],
		]),
		queries: new Set([PERSON_MODEL_QUERY]),
		inputAdapters: new Map([[inputAdapter, adaptForm]]),
		projections: new Set<string>(),
	};
}
function adaptForm(
	raw: Record<string, unknown>,
): ReturnType<import("../../domains/tool-runtime").InputAdapter> {
	const value = { ...raw };
	for (const key of [
		"expectedRevision",
		"generation",
		"version",
		"expectedTurn",
		"evaluationRevision",
	]) {
		const wire = value[key];
		if (typeof wire === "string" && /^\d{1,15}$/.test(wire))
			value[key] = Number(wire);
	}
	if (typeof value.topics === "string")
		value.topics = value.topics
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
	if (typeof value.selection === "string") {
		try {
			value.selection = JSON.parse(value.selection);
		} catch {
			return {
				ok: false,
				errors: [
					{ field: "selection", message: "確認する節を選んでください。" },
				],
			};
		}
	}
	return { ok: true, value };
}
type Models = ReturnType<typeof createPersonModels>;
type Replays = ReturnType<typeof createPersonReplays>;
type Evaluations = ReturnType<typeof createPersonEvaluations>;
type Services = {
	models: Models;
	replays: Replays;
	evaluations: Evaluations;
	session: ReturnType<typeof createPersonModelSession>;
	uiScope: string;
	available: () => boolean;
	receipt(db: Database, id: string): unknown;
	saveReceipt(db: Database, id: string, receipt: unknown): void;
};
function validate<O extends Operation>(
	operation: O,
	input: unknown,
): z.infer<(typeof operations)[O]> {
	const parsed = operations[operation].safeParse(input);
	if (!parsed.success) throw new Error("person_model_input_invalid");
	return parsed.data as z.infer<(typeof operations)[O]>;
}
function fromJson<T>(schema: z.ZodType<T>, input: string): T {
	try {
		const parsed = schema.safeParse(JSON.parse(input));
		if (parsed.success) return parsed.data;
	} catch {}
	throw new Error("person_model_input_invalid");
}
function evaluate(
	s: Services,
	db: Database,
	modelId: string,
	operation: string,
	input: unknown,
) {
	const bridge = s.evaluations;
	switch (operation) {
		case "eval-plan": {
			const edit = validate(operation, input);
			return bridge.planInTransaction(db, {
				modelId,
				...edit,
				plan: fromJson(evaluationPlan, edit.plan),
			});
		}
		case "eval-freeze": {
			const edit = validate(operation, input);
			return bridge.freezeInTransaction(db, {
				modelId,
				...edit,
				...fromJson(evaluationFreeze, edit.interview),
			});
		}
		case "eval-baseline": {
			const edit = validate(operation, input);
			return bridge.recordBaselineInTransaction(db, {
				modelId,
				...edit,
				answer: fromJson(baselineAnswer, edit.answer),
			});
		}
		case "eval-launch": {
			const edit = validate(operation, input);
			return bridge.launchInTransaction(db, {
				modelId,
				...edit,
				changedPairs: fromJson(z.array(key).max(6), edit.changedPairs),
			});
		}
		case "eval-clue":
			return bridge.clueInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "eval-blind":
			return bridge.blindInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "eval-rate": {
			const edit = validate(operation, input);
			return bridge.rateInTransaction(db, {
				modelId,
				...edit,
				rating: fromJson(evaluationRating, edit.rating),
			});
		}
		case "eval-audit":
			return bridge.auditInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		default:
			throw new Error("person_model_operation_unknown");
	}
}
function invoke(
	s: Services,
	db: Database,
	operation: string,
	input: unknown,
	requestId: string,
	target: string | undefined,
) {
	if (operation === "create")
		return s.models.createInTransaction(db, validate("create", input));
	if (!target || !modelRef.safeParse(target).success)
		throw new Error("person_model_not_found");
	const modelId = target;
	if (operation.startsWith("eval-"))
		return evaluate(s, db, modelId, operation, input);
	switch (operation) {
		case "capture":
			return s.models.captureInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "discard":
			return s.models.discardDraftInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "correct":
			return s.models.correctInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "reopen-topic":
			return s.models.reopenTopicInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "save":
			return s.models.saveVersionInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "permit":
			return s.models.permitVersionInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "share":
			return s.models.shareInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "unshare":
			return s.models.shareInTransaction(db, {
				modelId,
				...validate(operation, input),
				version: null,
			});
		case "delete":
			return s.models.deleteInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "replay":
			return s.replays.openReplayInTransaction(db, {
				modelId,
				...validate(operation, input),
			});
		case "send":
			return {
				modelId,
				...s.replays.sendReplayInTransaction(db, {
					modelId,
					requestId,
					...validate(operation, input),
				}),
			};
		case "cancel":
			return {
				modelId,
				...s.replays.cancelReplayInTransaction(db, {
					modelId,
					...validate(operation, input),
				}),
			};
		default:
			throw new Error("person_model_operation_unknown");
	}
}
function result(receipt: unknown, requestId: string, replay: boolean) {
	return {
		receipt,
		receiptRef: {
			owner: "person-model",
			operationId: requestId,
			digest: sha256Hex(JSON.stringify(receipt)),
		},
		resultRefs: [],
		replay,
		answerContext: {},
	};
}

export function createPersonModelAdapter(s: Services): DomainAdapter {
	return {
		ref: PERSON_MODEL_ADAPTER,
		describe: describePersonModelAdapter,
		session: s.session,
		availableInTransaction: s.available,
		artifactAvailableInTransaction: () => true,
		snapshotInTransaction: () => ({}),
		choicesInTransaction(db, ref) {
			return ref === "builtin:personModelTargetRef"
				? s.models.listInTransaction(db).map(({ modelId }, index) => ({
						ref: modelId,
						label: `人物モデル ${index + 1}`,
					}))
				: [];
		},
		invokeInTransaction(db, request) {
			const { origin, requestId, operationName, input } = request;
			if (origin.kind === "specialist" && operationName === prefix + "status") {
				const status = s.session.statusInTransaction(
					db,
					origin.workRef,
					origin.sessionId,
					origin.runId,
				);
				return { ...result(status, requestId, false), answerContext: status };
			}
			if (
				origin.kind !== "ui" ||
				origin.scope !== s.uiScope ||
				!operationName.startsWith(prefix)
			)
				throw new Error("permission_revoked");
			const old = s.receipt(db, requestId);
			if (old) return result(old, requestId, true);
			const receipt = invoke(
				s,
				db,
				operationName.slice(prefix.length),
				input,
				requestId,
				origin.targetRef,
			);
			s.saveReceipt(db, requestId, receipt);
			return result(receipt, requestId, false);
		},
		readInTransaction(db, id) {
			const saved = s.receipt(db, id);
			return saved ? result(saved, id, true) : null;
		},
		sourceInTransaction(db, query, target, params) {
			if (query !== PERSON_MODEL_QUERY) return null;
			const items = s.models.listInTransaction(db);
			if (!target)
				return {
					revision: 0,
					data: { items, model: null, replay: null, evaluation: null },
				};
			if (!items.some(({ modelId }) => modelId === target)) return null;
			const model = s.models.getInTransaction(db, target);
			const selection = z
				.object({ replayId: modelRef.optional() })
				.parse(params ?? {});
			let replay = null;
			if (selection.replayId) {
				try {
					replay = s.replays.replayInTransaction(
						db,
						target,
						selection.replayId,
					);
				} catch (error) {
					if (
						!(error instanceof Error) ||
						error.message !== "person_model_replay_unavailable"
					)
						throw error;
				}
			}
			return {
				revision: model.revision,
				data: {
					items,
					model,
					replay,
					evaluation: s.evaluations.getInTransaction(db, target),
				},
			};
		},
		targetInput: () => ({}),
		afterCommit: s.replays.flushCancellations,
	};
}

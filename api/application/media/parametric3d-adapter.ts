import { z } from "zod";
import { sha256Hex } from "../../infrastructure/digest";
import type {
	AdapterOrigin,
	AdapterResult,
	DomainAdapter,
} from "../../domains/tool-runtime";
import {
	parametric3dProjectDelete,
	parametric3dProjectRename,
	parametric3dWorkSave,
} from "../../domains/capabilities/contracts";
import type { Database } from "bun:sqlite";
import {
	parametric3dLimits,
	type Caller,
	type Parametric3dService,
} from "../../domains/parametric3d";

export const PARAMETRIC3D_ADAPTER_REF = "adapter:parametric3d@1";
const STUDIO = "query:parametric3d.studio@1";
const SAVE = "input:parametric3d.save@1";
const DELETE = "input:parametric3d.delete@1";
const RENAME = "input:parametric3d.rename@1";
const TARGET_REF = "builtin:parametric3dTargetRef";
/** The Forma-Pipe script the session's specialist edits. */
export const PARAMETRIC3D_SCRIPT_DOCUMENT = "workspace:parametric3d.script@1";

const receiptSchema = z.strictObject({
	projectId: z.string(),
	state: z.string(),
	workRef: z.string().optional(),
	revision: z.number().int().optional(),
	savedRevision: z.number().int().optional(),
	title: z.string().optional(),
});
type Receipt = z.infer<typeof receiptSchema>;
export const parametric3dDomainSchemas = {
	"domain:parametric3d.receipt@1": receiptSchema,
};

/** The screen sends every value as a string; revisions become integers here. */
function numbers(key: "workRef" | "projectId", ...names: string[]) {
	return (raw: Record<string, unknown>) => {
		const value: Record<string, unknown> = { [key]: raw[key] };
		const errors = names.flatMap((field) => {
			const text = raw[field];
			if (typeof text !== "string" || !/^[0-9]{1,9}$/.test(text))
				return [{ field, message: "版を確認してください" }];
			value[field] = Number(text);
			return [];
		});
		return errors.length
			? { ok: false as const, errors }
			: { ok: true as const, value };
	};
}

export const describeParametric3dAdapter = () => ({
	owner: "parametric3d",
	operations: new Map([
		[
			"parametric3d.save",
			{
				inputSchemaRef: "builtin:parametric3dWorkSave",
				effect: "write" as const,
			},
		],
		[
			"parametric3d.delete",
			{
				inputSchemaRef: "builtin:parametric3dProjectDelete",
				effect: "write" as const,
			},
		],
		[
			"parametric3d.rename",
			{
				inputSchemaRef: "builtin:parametric3dProjectRename",
				effect: "write" as const,
			},
		],
	]),
	queries: new Set([STUDIO]),
	inputAdapters: new Map([
		[SAVE, numbers("workRef", "expectedRevision")],
		[DELETE, numbers("projectId", "expectedSavedRevision")],
		[
			RENAME,
			(raw: Record<string, unknown>) => {
				const base = numbers("projectId", "expectedSavedRevision")(raw);
				if (!base.ok) return base;
				return typeof raw.title === "string" && raw.title.trim()
					? {
							ok: true as const,
							value: { ...base.value, title: raw.title.trim() },
						}
					: {
							ok: false as const,
							errors: [
								{ field: "title", message: "タイトルを入力してください" },
							],
						};
			},
		],
	]),
	projections: new Set(["projection:parametric3d.result@1"]),
	availability: "availability:parametric3d@1",
	workspaces: new Map([
		[
			PARAMETRIC3D_SCRIPT_DOCUMENT,
			{ path: "model.forma", mediaType: "text/plain" },
		],
	]),
});

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
	const parsed = schema.safeParse(input);
	if (!parsed.success) throw new Error("parametric3d_input_invalid");
	return parsed.data;
}
function callerOf(origin: AdapterOrigin): Caller {
	if (origin.kind === "ui") return { kind: "ui" };
	if (origin.kind === "specialist")
		return { kind: "specialist", runId: origin.runId, workRef: origin.workRef };
	throw new Error("origin_not_allowed");
}

export type Parametric3dAdapterOptions = {
	sessionLive?: (db: Database, sessionId: string) => boolean;
};

export function createParametric3dAdapter(
	service: Parametric3dService,
	options: Parametric3dAdapterOptions = {},
): DomainAdapter {
	/** A repeated request replays its receipt; anything new needs a live session. */
	function requireLiveSession(db: Database, input: unknown, requestId: string) {
		if (!options.sessionLive || service.receiptInTransaction(db, requestId))
			return;
		const workRef = (input as { workRef?: unknown } | null)?.workRef;
		const sessionId =
			typeof workRef === "string"
				? service.sessionOfWorkInTransaction(db, workRef)
				: null;
		if (sessionId && !options.sessionLive(db, sessionId))
			throw new Error("session_expired");
	}
	function result(
		receipt: Receipt,
		requestId: string,
		replay: boolean,
	): AdapterResult {
		return {
			receipt,
			receiptRef: {
				owner: "parametric3d",
				operationId: requestId,
				digest: sha256Hex(JSON.stringify(receipt)),
			},
			resultRefs: [
				{
					owner: "parametric3d",
					kind: "parametric3d.model",
					id: receipt.projectId,
					schemaRef: "domain:parametric3d.receipt@1",
					...(receipt.savedRevision !== undefined
						? { revision: receipt.savedRevision }
						: {}),
				},
			],
			replay,
			answerContext: { projectId: receipt.projectId, state: receipt.state },
		};
	}
	return {
		ref: PARAMETRIC3D_ADAPTER_REF,
		describe: describeParametric3dAdapter,
		availableInTransaction: () => service.executor.available(),
		snapshotInTransaction: (db) => ({
			items: service
				.listInTransaction(db, parametric3dLimits.choices)
				.map(({ id, title, savedRevision }) => ({ id, title, savedRevision })),
		}),
		choicesInTransaction: (db, inputSchemaRef) =>
			inputSchemaRef === TARGET_REF
				? service
						.listInTransaction(db, parametric3dLimits.choices)
						.map(({ id, title }) => ({ ref: id, label: title }))
				: [],
		invokeInTransaction(db, request) {
			const caller = callerOf(request.origin);
			const { requestId } = request;
			switch (request.operationName) {
				case "parametric3d.save": {
					requireLiveSession(db, request.input, requestId);
					const outcome = service.saveInTransaction(
						db,
						caller,
						parseInput(parametric3dWorkSave, request.input),
						requestId,
					);
					return result(outcome.receipt, requestId, outcome.replay);
				}
				case "parametric3d.delete": {
					const outcome = service.deleteInTransaction(
						db,
						caller,
						parseInput(parametric3dProjectDelete, request.input),
						requestId,
					);
					return result(outcome.receipt, requestId, outcome.replay);
				}
				case "parametric3d.rename": {
					const outcome = service.renameInTransaction(
						db,
						caller,
						parseInput(parametric3dProjectRename, request.input),
						requestId,
					);
					return result(outcome.receipt, requestId, outcome.replay);
				}
				default:
					throw new Error("parametric3d_operation_unknown");
			}
		},
		readInTransaction(db, operationId) {
			const saved = service.receiptInTransaction(db, operationId);
			return saved ? result(saved, operationId, true) : null;
		},
		sourceInTransaction(db, query, targetRef) {
			if (query !== STUDIO) return null;
			return {
				revision: service.revisionInTransaction(db),
				data: service.studioInTransaction(db, targetRef),
			};
		},
		targetInput: () => ({}),
		session: {
			hasTargetInTransaction: (db, targetRef) =>
				service.hasSavedInTransaction(db, targetRef),
			openInTransaction: (db, input) =>
				service.openWorkInTransaction(db, input),
			stateInTransaction: (db, workRef) =>
				service.workStateInTransaction(db, workRef),
			beginTurnInTransaction: (db, workRef, runId) =>
				service.beginTurnInTransaction(db, workRef, runId),
			endTurnInTransaction: (db, workRef, runId) =>
				service.endTurnInTransaction(db, workRef, runId),
			endInTransaction: (db, workRef, mode) =>
				service.endWorkInTransaction(db, workRef, mode),
			document: {
				readInTransaction: (db, workRef) =>
					service.documentInTransaction(db, workRef),
				check(text) {
					const checked = service.checkScript(text);
					return checked.ok
						? {
								ok: true,
								value: { script: checked.script, inspect: checked.inspect },
								fixes: [],
							}
						: {
								ok: false,
								code: "forma_eval_failed",
								issues: [{ path: "model.forma", rule: checked.error }],
								fixes: [],
							};
				},
				commitInTransaction: (db, workRef, input) =>
					service.commitDocumentInTransaction(
						db,
						callerOf(input.origin),
						workRef,
						{
							baseRevision: input.baseRevision,
							...(input.title !== undefined ? { title: input.title } : {}),
							script: (input.value as { script: string }).script,
							inspect: (input.value as { inspect: never }).inspect,
						},
					),
				rejectInTransaction: (db, workRef, draft) =>
					service.rejectDocumentInTransaction(db, workRef, draft),
			},
		},
	};
}

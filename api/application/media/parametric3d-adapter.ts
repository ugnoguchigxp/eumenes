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
	parametric3dRestoreVersion,
	parametric3dTiltPart,
	parametric3dWorkRestore,
	parametric3dWorkSave,
} from "../../domains/capabilities/contracts";
import type { Database } from "bun:sqlite";
import {
	inspectDraft,
	parametric3dExtent,
	parametric3dLimits,
	type Caller,
	type FormaInspect,
	type Parametric3dService,
} from "../../domains/parametric3d";

export const PARAMETRIC3D_ADAPTER_REF = "adapter:parametric3d@1";
const STUDIO = "query:parametric3d.studio@1";
const SAVE = "input:parametric3d.save@1";
const DELETE = "input:parametric3d.delete@1";
const RENAME = "input:parametric3d.rename@1";
const RESTORE = "input:parametric3d.restore@1";
const TARGET_REF = "builtin:parametric3dTargetRef";
/** The Forma-Pipe script the session's specialist edits. */
export const PARAMETRIC3D_SCRIPT_DOCUMENT = "workspace:parametric3d.script@1";

const VERIFIED_DOCUMENT = "workspace:parametric3d.script@2";
const VERIFIED_BINDING = "binding:parametric3d.studio@6";
const receiptSchema = z.strictObject({
	projectId: z.string(),
	state: z.string(),
	workRef: z.string().optional(),
	revision: z.number().int().optional(),
	savedRevision: z.number().int().optional(),
	version: z.number().int().optional(),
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
		// The specialist's restore_version tool (the work is its session's own).
		[
			"parametric3d.restore",
			{
				inputSchemaRef: "builtin:parametric3dRestoreVersion",
				effect: "write" as const,
			},
		],
		// The specialist's tilt-part tool: the host writes the rotation (spec parametric3d-tilt-operation 2026-12-10).
		[
			"parametric3d.tilt",
			{
				inputSchemaRef: "builtin:parametric3dTiltPart",
				effect: "write" as const,
			},
		],
		[
			"parametric3d.tilt-verified",
			{
				inputSchemaRef: "builtin:parametric3dTiltPart",
				effect: "write" as const,
			},
		],
		// The screen's 「この保存版に戻す」, naming the work and the draft revision it showed.
		[
			"parametric3d.screen-restore",
			{
				inputSchemaRef: "builtin:parametric3dWorkRestore",
				effect: "write" as const,
			},
		],
	]),
	queries: new Set([STUDIO]),
	inputAdapters: new Map([
		[SAVE, numbers("workRef", "expectedRevision")],
		[DELETE, numbers("projectId", "expectedSavedRevision")],
		[
			RESTORE,
			(raw: Record<string, unknown>) => {
				const base = numbers("workRef", "expectedRevision", "version")(raw);
				// The screen asks again before it discards unsaved changes.
				return base.ok
					? {
							ok: true as const,
							value: {
								...base.value,
								discardDraft: raw.discardDraft === "true",
							},
						}
					: base;
			},
		],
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
		[VERIFIED_DOCUMENT, { path: "model.forma", mediaType: "text/plain" }],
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

/** The screen's source query: the conversation whose live draft it shows, and a saved version to show. */
const studioParams = z.strictObject({
	conversationId: z.string().min(1).max(128).optional(),
	version: z.number().int().min(1).optional(),
});

const RESULT_CHARS = 200;
const num = (n: number) => String(Math.round(n * 100) / 100);
const cut = (text: string) => [...text].slice(0, RESULT_CHARS).join("");
/** The measured facts every result and state line is made of (never inferred). */
function shapeFacts(inspect: FormaInspect | null) {
	const size = parametric3dExtent(inspect);
	const parts = inspect?.parts ?? [];
	return {
		size: size ? `外形 ${size.map(num).join("×")}mm` : null,
		watertight: parts.length
			? parts.every((part) => part.watertight)
				? "水密"
				: "水密でない部品あり"
			: null,
		parts: parts.map((part) => part.name),
	};
}
/** The memory text of a save: the title, the version and its measurement, within 200 characters. */
export function savedResultText(
	title: string,
	version: number,
	inspect: FormaInspect | null,
) {
	const facts = shapeFacts(inspect);
	const head = [`保存版${version}`, facts.size, facts.watertight].filter(
		(item): item is string => !!item,
	);
	const build = (shown: number) => {
		const names = facts.parts.slice(0, shown);
		const more = facts.parts.length - shown;
		const parts = names.length
			? [`部品 ${names.join(", ")}${more ? ` ほか${more}` : ""}`]
			: [];
		return `3Dモデル「${title}」を保存した（${[...head, ...parts].join("・")}）`;
	};
	let shown = facts.parts.length;
	let text = build(shown);
	while ([...text].length > RESULT_CHARS && shown > 1) text = build(--shown);
	return cut(text);
}
/** The memory text of a deletion: the last saved version and its size. */
export function deletedResultText(
	title: string,
	version: number,
	inspect: FormaInspect | null,
) {
	const facts = shapeFacts(inspect);
	const tail = [`最後の保存版${version}`, facts.size].filter(Boolean);
	return cut(`3Dモデル「${title}」を削除した（${tail.join("・")}）`);
}
/** The state line's value for a work: its draft against the latest save, or the save itself. */
export function workReportText(
	facts: ReturnType<Parametric3dService["reportFactsInTransaction"]>,
): string | null {
	if (!facts) return null;
	if (facts.saved && !facts.dirty) {
		const shape = shapeFacts(facts.saved.inspect);
		return cut(
			[`保存版${facts.saved.version}`, shape.size, shape.watertight]
				.filter(Boolean)
				.join("・"),
		);
	}
	if (!facts.hasScript) return null;
	return facts.saved
		? `下書き 版${facts.draftRevision}・保存版${facts.saved.version}から変更あり`
		: `下書き 版${facts.draftRevision}・未保存`;
}

/** The memory source of saved 3D results (registered in the memory's observed sources). */
export const PARAMETRIC3D_RESULT_SOURCE = "parametric3d";

export type Parametric3dAdapterOptions = {
	sessionLive?: (db: Database, sessionId: string) => boolean;
	/** The work of the conversation's live session of this adapter (the screen shows that draft); null: none. */
	liveWork?: (db: Database, conversationId: string) => string | null;
	/** Keep a saved result in memory, in the saving transaction (absent: nothing is recorded). */
	recordObservedResult?: (
		db: Database,
		input: { source: string; id: string; ordinal: number; text: string },
	) => void;
};

export function createParametric3dAdapter(
	service: Parametric3dService,
	options: Parametric3dAdapterOptions = {},
): DomainAdapter {
	/** A repeated request replays its receipt; anything new needs a live session. */
	function requireLiveSession(
		db: Database,
		workRef: string,
		requestId: string,
		origin: AdapterOrigin,
	) {
		if (service.receiptInTransaction(db, requestId)) return;
		const sessionId = service.sessionOfWorkInTransaction(db, workRef);
		if (sessionId && options.sessionLive && !options.sessionLive(db, sessionId))
			throw new Error("session_expired");
		if (
			origin.kind === "ui" &&
			options.liveWork &&
			(!origin.conversationId ||
				options.liveWork(db, origin.conversationId) !== workRef)
		)
			throw new Error("specialist_session_changed");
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
					const input = parseInput(parametric3dWorkSave, request.input);
					requireLiveSession(db, input.workRef, requestId, request.origin);
					const outcome = service.saveInTransaction(
						db,
						caller,
						input,
						requestId,
					);
					const saved = outcome.replay
						? null
						: service.savedResultInTransaction(db, outcome.receipt.projectId);
					// The finished result goes to memory with the save, so the conversation knows it.
					if (saved)
						options.recordObservedResult?.(db, {
							source: PARAMETRIC3D_RESULT_SOURCE,
							id: outcome.receipt.projectId,
							ordinal: saved.version,
							text: savedResultText(saved.title, saved.version, saved.inspect),
						});
					return result(outcome.receipt, requestId, outcome.replay);
				}
				case "parametric3d.delete": {
					const input = parseInput(parametric3dProjectDelete, request.input);
					// Read before the project and its versions are gone.
					const last = service.savedResultInTransaction(db, input.projectId);
					const outcome = service.deleteInTransaction(
						db,
						caller,
						input,
						requestId,
					);
					if (!outcome.replay && last)
						options.recordObservedResult?.(db, {
							source: PARAMETRIC3D_RESULT_SOURCE,
							id: outcome.receipt.projectId,
							ordinal: last.version + 1,
							text: deletedResultText(last.title, last.version, last.inspect),
						});
					return result(outcome.receipt, requestId, outcome.replay);
				}
				case "parametric3d.restore":
				case "parametric3d.screen-restore": {
					const fromTool = request.operationName === "parametric3d.restore";
					if (fromTool !== (caller.kind === "specialist"))
						throw new Error("origin_not_allowed");
					const input =
						caller.kind === "specialist"
							? {
									...parseInput(parametric3dRestoreVersion, request.input),
									workRef: caller.workRef,
								}
							: parseInput(parametric3dWorkRestore, request.input);
					requireLiveSession(db, input.workRef, requestId, request.origin);
					const outcome = service.restoreInTransaction(
						db,
						caller,
						input,
						requestId,
					);
					const done = result(outcome.receipt, requestId, outcome.replay);
					// The specialist's next doc.edit works on the restored draft: its revision and text.
					const document =
						caller.kind === "specialist"
							? service.documentInTransaction(db, input.workRef)
							: null;
					return {
						...done,
						answerContext: {
							projectId: outcome.receipt.projectId,
							state: outcome.receipt.state,
							version: outcome.receipt.version,
							revision: outcome.receipt.revision,
							...(document ? { document: document.text } : {}),
						},
					};
				}
				case "parametric3d.tilt-verified":
				case "parametric3d.tilt": {
					if (caller.kind !== "specialist")
						throw new Error("origin_not_allowed");
					requireLiveSession(db, caller.workRef, requestId, request.origin);
					const outcome = service.tiltInTransaction(
						db,
						caller,
						caller.workRef,
						parseInput(parametric3dTiltPart, request.input),
						request.operationName === "parametric3d.tilt-verified",
					);
					// No project is needed (a draft may be unsaved): the receipt names the work and its revision.
					const receipt = {
						workRef: caller.workRef,
						state: "tilted",
						revision: outcome.revision,
					};
					return {
						receipt,
						receiptRef: {
							owner: "parametric3d",
							operationId: requestId,
							digest: sha256Hex(JSON.stringify(receipt)),
						},
						resultRefs: [],
						replay: false,
						answerContext: {
							state: "tilted",
							...outcome,
							document:
								service.documentInTransaction(db, caller.workRef)?.text ?? "",
						},
					};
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
		sourceInTransaction(db, query, targetRef, params) {
			if (query !== STUDIO) return null;
			const parsed = studioParams.safeParse(params ?? {});
			if (!parsed.success) throw new Error("parametric3d_input_invalid");
			const { conversationId, version } = parsed.data;
			// The draft is the one of this conversation's live session; none without a conversation.
			const workRef =
				conversationId && options.liveWork
					? options.liveWork(db, conversationId)
					: null;
			return {
				revision: service.revisionInTransaction(db),
				data: service.studioInTransaction(db, {
					viewingId: targetRef,
					workRef,
					...(version !== undefined ? { version } : {}),
				}),
			};
		},
		screenFactsInTransaction(db, screen) {
			if (!screen.focus || screen.phase !== "ready") return [];
			const workRef =
				screen.workRef !== undefined
					? screen.workRef
					: screen.conversationId && options.liveWork
						? options.liveWork(db, screen.conversationId)
						: null;
			if (!workRef) return [];
			// Only a part the work's latest measurement has; anything else says nothing.
			const part = service
				.workPartsInTransaction(db, workRef)
				?.find((item) => item.name === screen.focus);
			return part
				? [
						`画面で選択中の部品: ${part.name}（size=[${part.size.map(num).join(", ")}]）`,
					]
				: [];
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
			reportInTransaction: (db, workRef) =>
				workReportText(service.reportFactsInTransaction(db, workRef)),
			document: {
				readInTransaction(db, workRef) {
					const draft = service.documentInTransaction(db, workRef);
					if (!draft) return null;
					return {
						...draft,
						inspection: {
							bindingRevisionId: VERIFIED_BINDING,
							documentRef: VERIFIED_DOCUMENT,
							inspect: (input) =>
								inspectDraft(service.executor, draft.text, input),
						},
					};
				},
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

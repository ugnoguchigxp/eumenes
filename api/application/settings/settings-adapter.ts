import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { z, ZodError } from "zod";
import type {
	ArtifactDefinitionV1,
	DocumentDescription,
	DocumentPathInfo,
	Capabilities,
	DocumentFieldV1,
} from "../../domains/capabilities";
import type { SettingsService } from "../../domains/settings";
import {
	asrLanguages,
	settingsSchema,
	type Settings,
} from "../../domains/settings/contracts";
import type { AdapterResult, DomainAdapter } from "../../domains/tool-runtime";
import {
	type ApplyKey,
	applyStructures,
	connectionTargets,
	followPurposeChange,
	followRouteRules,
	resourceTargets,
	routeSummaries,
	structureSchemaRefs,
} from "./settings-structures";
import {
	isRowDeleteOperation,
	rowDeleteOperations,
	rowDeletion,
} from "./settings-row-deletes";

export const SETTINGS_ADAPTER_REF = "adapter:settings@1";
const SETTINGS_DOCUMENT = "document:settings@1";
const DOCUMENT_QUERY = "query:settings.document@1";
const TTS_RESOURCES_QUERY = "query:settings.tts-resources@1";
const LLM_RESOURCES_QUERY = "query:settings.llm-resources@1";
const ASR_RESOURCES_QUERY = "query:settings.asr-resources@1";
const RESOURCES_QUERY = "query:settings.resources@1";
const CONNECTIONS_QUERY = "query:settings.connections@1";
const LIVE_CONNECTIONS_QUERY = "query:settings.live-connections@1";
const ROUTES_QUERY = "query:settings.routes@1";
const ASR_LANGUAGES_QUERY = "query:settings.asr-languages@1";
/** The connection's API key: a confidential field that travels in `keys`, not in `changes`. */
const API_KEY_PATH = "$.connections[id=$target].apiKey";
const APPLY_SCHEMA_REF = "schema:settings-apply@3";

/**
 * Field visibility conditions the Web counterpart evaluates (see `voice-presentation.ts`). The
 * local-voice conditions all imply that the local speech target is chosen; every one except
 * `speech-local` also implies that the LARM voice catalog lists the saved (or default) voice.
 */
export const settingsConditions = [
	/** The speech target being adjusted is the local (LARM) voice. */
	"condition:settings.speech-local@1",
	/** The selected local voice offers at least one style. */
	"condition:settings.larm-style@1",
	/** The selected local voice reports a speed range. */
	"condition:settings.larm-speed@1",
	/** The selected local voice reports a pitch range. */
	"condition:settings.larm-pitch@1",
	/** The selected local voice reports an intonation range (also gates automatic intonation). */
	"condition:settings.larm-intonation@1",
	/** `larm-intonation` and automatic intonation is on in the draft. */
	"condition:settings.larm-auto-strength@1",
	/** The browser can route playback to a chosen output device. */
	"condition:settings.output-device-selectable@1",
	/** The connection chosen as the field's target is a Claude Agent SDK connection. */
	"condition:settings.connection-claude-agent-sdk@1",
	/** The connection chosen as the field's target is an OpenAI-compatible HTTP connection. */
	"condition:settings.connection-openai-compatible@1",
	/** The model chosen as the field's target is a conversation (LLM) model. */
	"condition:settings.resource-llm@1",
	"condition:settings.connection-workers-ai@1",
	"condition:settings.connection-custom-url@1",
	/** Kept for validation of immutable display revisions 12 and 13. */
	"condition:settings.background-live2d@1",
	"condition:settings.background-avatar@1",
] as const;

// ---- fixed paths ---------------------------------------------------------------------------

type Segment = { key: string; selectById: boolean };

/** `$.a.b` / `$.resources[id=$target].voice` as segments, or null when not that shape. */
function parseSettingsPath(path: string): Segment[] | null {
	if (!path.startsWith("$")) return null;
	const segments: Segment[] = [];
	for (const part of path.slice(1).split(".").slice(1)) {
		const match = /^([A-Za-z][A-Za-z0-9_]{0,40})(\[id=\$target\])?$/.exec(part);
		if (!match) return null;
		segments.push({ key: match[1]!, selectById: !!match[2] });
	}
	return path.startsWith("$.") && segments.length ? segments : null;
}

type Def = {
	type: string;
	innerType?: z.ZodType;
	element?: z.ZodType;
	shape?: Record<string, z.ZodType>;
};
const defOf = (schema: z.ZodType) => (schema as unknown as { def: Def }).def;
const WRAPPERS = ["optional", "nullable", "default", "prefault", "readonly"];
/** The schema under optional/nullable/default wrappers. */
function unwrap(schema: z.ZodType): z.ZodType {
	let current = schema;
	while (WRAPPERS.includes(defOf(current).type) && defOf(current).innerType)
		current = defOf(current).innerType!;
	return current;
}
const wrappedBy = (schema: z.ZodType, type: string) => {
	for (let s = schema; ; s = defOf(s).innerType!) {
		if (defOf(s).type === type) return true;
		if (!WRAPPERS.includes(defOf(s).type) || !defOf(s).innerType) return false;
	}
};
/** Values the host manages; no registered field may write them. */
const MANAGED_KEYS = new Set(["revision", "epoch", "id", "curationLarmEpoch"]);

type LeafKind = "string" | "number" | "boolean" | "array";
type Leaf = {
	kind: LeafKind;
	schema: z.ZodType;
	optional: boolean;
	nullable: boolean;
	/** Segment keys that choose an array element by id, in path order. */
	selects: number;
};

/** The leaf a fixed path names in the settings schema, or null when the path is not a field. */
export function settingsLeaf(path: string): Leaf | null {
	const segments = parseSettingsPath(path);
	if (!segments) return null;
	let node: z.ZodType = settingsSchema;
	let leafSchema: z.ZodType | undefined;
	let selects = 0;
	let parentOptional = false;
	for (const [index, { key, selectById }] of segments.entries()) {
		if (index > 0 && wrappedBy(node, "optional")) parentOptional = true;
		const object = unwrap(node);
		const shape = defOf(object).type === "object" ? defOf(object).shape : null;
		if (!shape || !Object.hasOwn(shape, key) || MANAGED_KEYS.has(key))
			return null;
		leafSchema = shape[key]!;
		node = leafSchema;
		if (selectById) {
			const array = unwrap(node);
			if (defOf(array).type !== "array" || !defOf(array).element) return null;
			node = defOf(array).element!;
			const element = unwrap(node);
			if (
				defOf(element).type !== "object" ||
				!Object.hasOwn(defOf(element).shape ?? {}, "id")
			)
				return null;
			selects++;
			if (index === segments.length - 1) return null;
		}
	}
	if (!leafSchema) return null;
	const inner = unwrap(leafSchema);
	const type = defOf(inner).type;
	let kind: LeafKind;
	if (type === "string" || type === "enum") kind = "string";
	else if (type === "number") kind = "number";
	else if (type === "boolean") kind = "boolean";
	else if (type === "array") {
		const element = defOf(inner).element && unwrap(defOf(inner).element!);
		if (!element || !["string", "enum"].includes(defOf(element).type))
			return null;
		kind = "array";
	} else return null;
	return {
		kind,
		schema: leafSchema,
		optional: wrappedBy(leafSchema, "optional") || parentOptional,
		nullable: wrappedBy(leafSchema, "nullable"),
		selects,
	};
}

const finite = (value: number | null | undefined) =>
	typeof value === "number" && Math.abs(value) < Number.MAX_SAFE_INTEGER
		? value
		: undefined;

/** What the settings schema says about a registered path (kind, bounds, optional, nullable). */
export function describeSettingsPath(path: string): DocumentPathInfo | null {
	if (path === API_KEY_PATH)
		return { kind: "string", maxLength: 4096, optional: true, nullable: true };
	const leaf = settingsLeaf(path);
	if (!leaf) return null;
	const inner = unwrap(leaf.schema) as unknown as {
		options?: string[];
		minValue?: number | null;
		maxValue?: number | null;
		format?: string | null;
		maxLength?: number | null;
		minLength?: number | null;
		def: Def;
	};
	const common = { optional: leaf.optional, nullable: leaf.nullable };
	if (leaf.kind === "boolean") return { kind: "boolean", ...common };
	if (leaf.kind === "number") {
		const min = finite(inner.minValue);
		const max = finite(inner.maxValue);
		return {
			kind: inner.format === "safeint" ? "integer" : "number",
			...(min !== undefined ? { min } : {}),
			...(max !== undefined ? { max } : {}),
			...common,
		};
	}
	if (leaf.kind === "array") {
		const element = unwrap(
			defOf(inner as unknown as z.ZodType).element!,
		) as unknown as {
			options?: string[];
		};
		return {
			kind: "array",
			...(element.options ? { values: [...element.options] } : {}),
			...common,
		};
	}
	if (defOf(inner as unknown as z.ZodType).type === "enum")
		return { kind: "enum", values: [...(inner.options ?? [])], ...common };
	const maxLength = finite(inner.maxLength);
	return {
		kind: "string",
		...(maxLength !== undefined ? { maxLength } : {}),
		...common,
	};
}

/**
 * `[id=$target]` paths list their targets with a registered query: the TTS models for a model's
 * voice and speed, all models for its other fields, the connections for a connection's.
 */
function settingsTargetQuery(path: string): string | null {
	if (path === API_KEY_PATH) return CONNECTIONS_QUERY;
	const segments = parseSettingsPath(path);
	if (!segments || !settingsLeaf(path)?.selects) return null;
	if (segments[0]!.key === "connections") return CONNECTIONS_QUERY;
	if (segments[0]!.key !== "resources") return null;
	const last = segments.at(-1)!.key;
	return last === "voice" || last === "speed"
		? TTS_RESOURCES_QUERY
		: RESOURCES_QUERY;
}

// ---- operation input -----------------------------------------------------------------------

const fieldId = z.string().regex(/^[a-z][a-z0-9.-]{0,80}$/);
/**
 * Wire values are strings (booleans "true"/"false", numbers in decimal, arrays as a JSON array
 * of strings), as every OpenUI event value is; the registered path's schema decides the type.
 */
const change = z
	.strictObject({
		fieldId,
		target: z.uuid().optional(),
		value: z.string().max(4096).optional(),
		unset: z.literal(true).optional(),
	})
	.refine((c) => (c.value === undefined) !== (c.unset === undefined), {
		message: "value_or_unset",
	});
/** A new key for a connection; a saved key is deleted by the row operation `settings.delete-key`. */
const key = z.strictObject({
	connectionId: z.uuid(),
	value: z.string().min(1).max(4096),
});
const structural = z.strictObject({
	structure: z.string().max(80),
	input: z.record(z.string(), z.unknown()),
});
const settingsApplyInput = z
	.strictObject({
		expectedRevision: z.number().int().min(0),
		structural: z.array(structural).max(16).optional(),
		changes: z.array(change).max(64).optional(),
		keys: z.array(key).max(32).optional(),
	})
	// A key alone is content: nothing_to_apply only when every list is empty.
	.refine(
		(i) => !!i.structural?.length || !!i.changes?.length || !!i.keys?.length,
		{ message: "nothing_to_apply" },
	);

/** What the adapter needs to know about a registered field. */
export type SettingsField = Pick<
	DocumentFieldV1,
	"fieldId" | "document" | "path" | "unset"
>;
/** The registered fields of the settings document: supplied by the host's capabilities. */
export type SettingsFieldLookup = (
	tx: Database,
	fieldId: string,
) => SettingsField | undefined;

/** Fields registered on published artifacts, looked up by field id. */
export function publishedSettingsFields(
	capabilities: () => Pick<
		Capabilities,
		"artifactsInTransaction" | "documentInTransaction"
	>,
): SettingsFieldLookup {
	return (tx, id) => {
		const reads = capabilities();
		for (const entry of reads.artifactsInTransaction(tx)) {
			const document = reads.documentInTransaction(tx, entry.artifactRevisionId)
				?.document as Partial<ArtifactDefinitionV1> | undefined;
			const found = document?.fields?.find((f) => f.fieldId === id);
			if (found) return found;
		}
		return undefined;
	};
}

function decode(leaf: Leaf, wire: string): unknown {
	if (leaf.kind === "string") return wire;
	if (leaf.kind === "boolean") {
		if (wire !== "true" && wire !== "false") throw new Error("invalid_value");
		return wire === "true";
	}
	if (leaf.kind === "number") {
		const value = Number(wire);
		if (!wire.trim() || !Number.isFinite(value))
			throw new Error("invalid_value");
		return value;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(wire);
	} catch {
		throw new Error("invalid_value");
	}
	if (!Array.isArray(parsed) || parsed.some((v) => typeof v !== "string"))
		throw new Error("invalid_value");
	return parsed;
}

/** Put `value` at the path of `settings` (array elements chosen by id); `undefined` deletes. */
function writeAt(
	settings: Settings,
	segments: Segment[],
	target: string | undefined,
	apply: (container: Record<string, unknown>, key: string) => void,
) {
	let container = settings as unknown as Record<string, unknown>;
	for (const [index, { key, selectById }] of segments.entries()) {
		if (index === segments.length - 1) {
			apply(container, key);
			return;
		}
		const next = container[key];
		if (selectById) {
			const element = Array.isArray(next)
				? (next as Record<string, unknown>[]).find((e) => e.id === target)
				: undefined;
			if (!element) throw new Error("target_not_found");
			container = element;
		} else if (next && typeof next === "object" && !Array.isArray(next))
			container = next as Record<string, unknown>;
		else throw new Error("path_not_found");
	}
}

/** The saved document with the changes applied; every rejection is a safe error code. */
function applyChanges(
	saved: Settings,
	changes: NonNullable<z.infer<typeof settingsApplyInput>["changes"]>,
	lookup: (id: string) => SettingsField | undefined,
	targets: (query: string) => ReadonlySet<string>,
): Settings {
	const next = structuredClone(saved);
	const seen = new Set<string>();
	// A model's purpose first: it resets the purpose's own values, which later changes may set.
	// historyTopicCuration.conversationId first so its container exists for backfillFrom or is deleted cleanly.
	const isPurpose = (item: (typeof changes)[number]) =>
		lookup(item.fieldId)?.path === "$.resources[id=$target].purpose";
	const isHistoryConv = (item: (typeof changes)[number]) =>
		lookup(item.fieldId)?.path === "$.historyTopicCuration.conversationId";
	const ordered = [...changes].sort((a, b) => {
		const pa = isPurpose(a) ? 2 : isHistoryConv(a) ? 1 : 0;
		const pb = isPurpose(b) ? 2 : isHistoryConv(b) ? 1 : 0;
		return pb - pa;
	});
	for (const item of ordered) {
		const field = lookup(item.fieldId);
		if (!field || field.document !== SETTINGS_DOCUMENT)
			throw new Error("field_not_registered");
		const segments = parseSettingsPath(field.path);
		const leaf = settingsLeaf(field.path);
		if (!segments || !leaf) throw new Error("field_not_registered");
		if (leaf.selects ? !item.target : item.target)
			throw new Error("target_invalid");
		if (item.target) {
			// Only the targets the field's registered query lists, not any element of the array.
			const query = settingsTargetQuery(field.path);
			if (!query) throw new Error("target_invalid");
			if (!targets(query).has(item.target)) throw new Error("target_not_found");
		}
		const slot = `${item.fieldId}:${item.target ?? ""}`;
		if (seen.has(slot)) throw new Error("duplicate_change");
		seen.add(slot);
		if (field.path.startsWith("$.historyTopicCuration.")) {
			const subKey = segments[1]!.key;
			if (item.unset) {
				if (subKey === "conversationId") delete next.historyTopicCuration;
				else if (next.historyTopicCuration)
					delete (next.historyTopicCuration as Record<string, unknown>)[subKey];
			} else {
				const value = decode(leaf, item.value!);
				if (!next.historyTopicCuration) {
					if (subKey !== "conversationId") throw new Error("path_not_found");
					next.historyTopicCuration = {
						conversationId: value as string,
					};
				} else {
					(next.historyTopicCuration as Record<string, unknown>)[subKey] =
						value;
				}
			}
			continue;
		}
		if (item.unset) {
			if (
				!field.unset ||
				(field.unset === "delete-key" && !leaf.optional) ||
				(field.unset === "null" && !leaf.nullable) ||
				(field.unset === "empty-string" && leaf.kind !== "string")
			)
				throw new Error("unset_not_allowed");
			writeAt(next, segments, item.target, (container, name) => {
				if (field.unset === "delete-key") delete container[name];
				else container[name] = field.unset === "null" ? null : "";
			});
		} else {
			const value = decode(leaf, item.value!);
			writeAt(next, segments, item.target, (container, name) => {
				container[name] = value;
			});
			if (isPurpose(item)) followPurposeChange(saved, next, item.target!);
		}
	}
	return next;
}

type Credentials = ReadonlyArray<{
	id: string;
	credentialAvailable: boolean;
	source?: string;
}>;
/** The targets a registered query lists for the document, or null for other queries. */
function targetsOf(
	query: string,
	doc: Settings,
	credentials: () => Credentials,
) {
	switch (query) {
		case TTS_RESOURCES_QUERY:
			return resourceTargets(doc, "tts");
		case LLM_RESOURCES_QUERY:
			return resourceTargets(doc, "llm");
		case ASR_RESOURCES_QUERY:
			return resourceTargets(doc, "asr");
		case RESOURCES_QUERY:
			return resourceTargets(doc);
		case CONNECTIONS_QUERY:
			return connectionTargets(doc, credentials());
		default:
			return null;
	}
}

// ---- adapter -------------------------------------------------------------------------------

const sha256 = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** What the settings adapter offers, without a settings service (bundle checks, evaluation). */
export const describeSettingsAdapter = () => ({
	owner: "settings",
	operations: new Map([
		[
			"settings.apply-v4",
			{ inputSchemaRef: "schema:settings-apply@4", effect: "write" as const },
		],
		[
			"settings.apply",
			{ inputSchemaRef: APPLY_SCHEMA_REF, effect: "write" as const },
		],
		...Object.entries(rowDeleteOperations).map(
			([name, inputSchemaRef]) =>
				[name, { inputSchemaRef, effect: "write" as const }] as const,
		),
	]),
	queries: new Set([
		DOCUMENT_QUERY,
		TTS_RESOURCES_QUERY,
		LLM_RESOURCES_QUERY,
		ASR_RESOURCES_QUERY,
		RESOURCES_QUERY,
		CONNECTIONS_QUERY,
		LIVE_CONNECTIONS_QUERY,
		ROUTES_QUERY,
		ASR_LANGUAGES_QUERY,
	]),
	structures: new Map(
		Object.entries(structureSchemaRefs).map(([ref, inputSchemaRef]) => [
			ref,
			{ inputSchemaRef },
		]),
	),
	inputAdapters: new Map(),
	projections: new Set<string>(),
	availability: "availability:settings@1",
	documents: new Map([
		[
			SETTINGS_DOCUMENT,
			{
				describePath: describeSettingsPath,
				targetQuery: settingsTargetQuery,
			} satisfies DocumentDescription,
		],
	]),
	conditions: new Set<string>(settingsConditions),
});

export type SettingsAdapterPorts = Pick<
	SettingsService,
	| "inTransaction"
	| "applyInTransaction"
	| "notifyChanged"
	| "diagnostics"
	| "hasStoredKeyInTransaction"
>;

/**
 * The typed settings adapter. The settings domain keeps storage, encryption, revision,
 * connection epochs and request replay; this adapter only turns registered field changes into
 * the whole document and hands it to the domain's `applyInTransaction`. Settings are never
 * changed from a conversation.
 */
export function createSettingsAdapter(
	settings: SettingsAdapterPorts,
	options: { fields: SettingsFieldLookup },
): DomainAdapter {
	// `afterCommit` runs after every writer commit that flushes the adapters; only an applied document is a change.
	let applyPending = false;
	/** Saves a whole document through the domain and returns the receipt: ids and the revision, never values or secrets. */
	function commit(
		tx: Database,
		requestId: string,
		next: {
			expectedRevision: number;
			savedRevision?: number;
			document: Settings;
			keys: ApplyKey[];
			confirmLarmOrigin?: string;
			structural: string[];
			changed: Array<{ fieldId: string; target?: string }>;
		},
	): AdapterResult {
		const { expectedRevision, document, keys, confirmLarmOrigin } = next;
		const savedRevision = next.savedRevision ?? expectedRevision;
		// A replayed request carries the revision it was first sent against.
		document.revision = expectedRevision;
		const valid = settingsSchema.safeParse(document);
		if (!valid.success) {
			if (savedRevision !== expectedRevision)
				throw new Error("revision_conflict");
			throw new Error("invalid_settings");
		}
		let applied: ReturnType<SettingsAdapterPorts["applyInTransaction"]>;
		try {
			applied = settings.applyInTransaction(tx, {
				requestId,
				expectedRevision,
				settings: valid.data,
				keys: keys.map((k) => ({
					connectionId: k.connectionId,
					value: k.delete ? null : k.value!,
				})),
				...(confirmLarmOrigin !== undefined ? { confirmLarmOrigin } : {}),
			});
		} catch (error) {
			if (error instanceof ZodError) throw new Error("invalid_settings");
			throw error;
		}
		applyPending = true;
		const receipt = {
			version: 1,
			requestId,
			revision: applied.settings.revision,
			structural: next.structural,
			changed: next.changed,
			keys: keys.length,
		};
		return {
			receipt,
			receiptRef: {
				owner: "settings",
				operationId: requestId,
				digest: sha256(receipt),
			},
			resultRefs: [
				{
					owner: "settings",
					kind: "settings",
					id: "document",
					schemaRef: "domain:settings.document@1",
					revision: applied.settings.revision,
				},
			],
			replay: applied.replay,
		};
	}
	return {
		ref: SETTINGS_ADAPTER_REF,
		describe: describeSettingsAdapter,
		availableInTransaction: () => true,
		snapshotInTransaction: () => ({ items: [] }),
		invokeInTransaction(tx, request): AdapterResult {
			if (request.origin.kind !== "ui")
				throw new Error("capability_unavailable");
			if (isRowDeleteOperation(request.operationName)) {
				const saved = settings.inTransaction(tx);
				const deletion = rowDeletion(
					request.operationName,
					saved,
					request.input,
					(id) => settings.hasStoredKeyInTransaction(tx, id),
				);
				return commit(tx, request.requestId, {
					expectedRevision: saved.revision,
					document: deletion.document,
					keys: deletion.keys,
					structural: deletion.structure ? [deletion.structure] : [],
					changed: [],
				});
			}
			if (
				!["settings.apply", "settings.apply-v4"].includes(request.operationName)
			)
				throw new Error("capability_unavailable");
			const parsed = settingsApplyInput.safeParse(request.input);
			if (!parsed.success) throw new Error("invalid_input");
			const input = parsed.data;
			const saved = settings.inTransaction(tx);
			let document: Settings;
			let keys: ApplyKey[];
			let confirmLarmOrigin: string | undefined;
			try {
				// Structure first, then the field changes (which may name the new ids as targets).
				const staged = applyStructures(
					saved,
					input.structural ?? [],
					input.keys ?? [],
				);
				keys = staged.keys;
				confirmLarmOrigin = staged.confirmLarmOrigin;
				const credentials = () => settings.diagnostics().connections;
				document = applyChanges(
					staged.settings,
					input.changes ?? [],
					(id) => options.fields(tx, id),
					(query) =>
						new Set(
							targetsOf(query, staged.settings, credentials)?.map((t) => t.id),
						),
				);
				followRouteRules(saved, document);
			} catch (error) {
				// A stale draft names what may no longer exist: report the conflict first.
				if (saved.revision !== input.expectedRevision)
					throw new Error("revision_conflict");
				throw error;
			}
			return commit(tx, request.requestId, {
				expectedRevision: input.expectedRevision,
				savedRevision: saved.revision,
				document,
				keys,
				confirmLarmOrigin,
				structural: (input.structural ?? []).map((s) => s.structure),
				changed: (input.changes ?? []).map((c) => ({
					fieldId: c.fieldId,
					...(c.target ? { target: c.target } : {}),
				})),
			});
		},
		// The saved document is the receipt: the confirmed revision is in the result reference.
		readInTransaction: () => null,
		sourceInTransaction(tx, query) {
			const current = settings.inTransaction(tx);
			const revision = current.revision;
			if (query === LIVE_CONNECTIONS_QUERY)
				return {
					revision,
					data: {
						options: current.connections
							.filter(
								(c) =>
									c.enabled &&
									(!c.kind || c.kind === "openai-compatible") &&
									new URL(c.baseUrl).origin === "https://api.openai.com",
							)
							.map((c) => ({ value: c.id, label: c.name })),
					},
				};
			if (query === DOCUMENT_QUERY)
				return { revision, data: { revision, settings: current } };
			if (query === ROUTES_QUERY)
				return { revision, data: { routes: routeSummaries(current) } };
			if (query === ASR_LANGUAGES_QUERY)
				return {
					revision,
					data: {
						options: asrLanguages.map(([value, label]) => ({ value, label })),
					},
				};
			const targets = targetsOf(
				query,
				current,
				() => settings.diagnostics().connections,
			);
			if (!targets) return null;
			// `options` is the same list as select choices (value = target id).
			return {
				revision,
				data: {
					targets,
					options: targets.map((t) => ({
						value: t.id,
						label: "selectLabel" in t ? t.selectLabel : t.label,
					})),
					...(query === TTS_RESOURCES_QUERY
						? { localAvailable: current.routes.tts.mode !== "cloud-only" }
						: {}),
				},
			};
		},
		targetInput: () => ({}),
		afterCommit: () => {
			if (!applyPending) return;
			applyPending = false;
			settings.notifyChanged();
		},
	};
}

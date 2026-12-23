import { RESULT_MAX_TOKENS, fitLines, lineText } from "./input-text";

/** Fields no answer needs: identifiers, digests and revisions the host and the screen work with. */
const HIDDEN_KEY = /(^id$|Ids?$|Digest$|^digest$|^revision$|Revision$|^kind$)/;

function valueText(value: unknown): string | null {
	if (value === null || value === undefined || value === "") return null;
	if (typeof value === "string") return lineText(value);
	if (typeof value === "number" || typeof value === "boolean")
		return String(value);
	if (Array.isArray(value)) {
		const parts = value.flatMap((item) => {
			const text =
				item && typeof item === "object"
					? objectText(item as Record<string, unknown>)
					: valueText(item);
			return text ? [text] : [];
		});
		return parts.length ? parts.join("、") : null;
	}
	if (typeof value === "object")
		return objectText(value as Record<string, unknown>);
	return null;
}

function objectText(value: Record<string, unknown>): string | null {
	const parts = Object.entries(value).flatMap(([key, item]) => {
		if (HIDDEN_KEY.test(key)) return [];
		const text = valueText(item);
		return text ? [`${key} ${text}`] : [];
	});
	return parts.length ? parts.join("、") : null;
}

/** One item per field, nested fields on their parent's line. */
function fieldLines(result: unknown): string[] {
	if (result === null || result === undefined) return [];
	if (typeof result !== "object" || Array.isArray(result)) {
		const text = valueText(result);
		return text ? [`- ${text}`] : [];
	}
	return Object.entries(result as Record<string, unknown>).flatMap(
		([key, value]) => {
			if (HIDDEN_KEY.test(key)) return [];
			const text = valueText(value);
			return text ? [`- ${key}: ${text}`] : [];
		},
	);
}

type Schema = {
	type?: unknown;
	description?: unknown;
	enum?: unknown;
	properties?: Record<string, Schema>;
	required?: unknown;
	items?: Schema;
};

/** A tool's parameters as one line: `name（型、必須）説明`, joined by `、`. */
function parametersText(schema: unknown): string | null {
	const root = schema as Schema;
	if (!root || typeof root !== "object") return null;
	// A schema that is not a flat object of fields is given as it is, field by field.
	if (!root.properties) return valueText(root);
	const required = new Set(Array.isArray(root.required) ? root.required : []);
	const parts = Object.entries(root.properties).map(([name, given]) => {
		const field: Schema = given && typeof given === "object" ? given : {};
		const nested =
			field.type === "object" || field.items?.properties
				? parametersText(field.items?.properties ? field.items : field)
				: null;
		const notes = [
			typeof field.type === "string"
				? field.type === "array" && typeof field.items?.type === "string"
					? `${field.items.type}の配列`
					: field.type
				: null,
			required.has(name) ? "必須" : null,
			Array.isArray(field.enum) ? `値は ${field.enum.join("・")}` : null,
		].filter((note): note is string => !!note);
		const description =
			typeof field.description === "string" ? lineText(field.description) : "";
		return `${name}（${notes.join("、")}）${description}${nested ? `［${nested}］` : ""}`;
	});
	return parts.length ? parts.join("、") : null;
}

type Candidate = {
	id?: unknown;
	title?: unknown;
	summary?: unknown;
	useWhen?: unknown;
	avoidWhen?: unknown;
	execution?: unknown;
	minImpact?: unknown;
	general?: unknown;
	produces?: unknown;
	inputs?: unknown;
	steps?: unknown;
	targets?: unknown;
	role?: unknown;
};

/** The first line of a search result that found no candidate. */
export const NO_CANDIDATES = "- 候補なし";

function candidateLine(candidate: Candidate): string {
	const text = (value: unknown) =>
		typeof value === "string" ? lineText(value) : null;
	const phrases = (value: unknown) => {
		if (typeof value === "string") return lineText(value) || null;
		if (!Array.isArray(value)) return null;
		const items = value
			.map((item) => (typeof item === "string" ? lineText(item) : ""))
			.filter(Boolean);
		return items.length ? items.join("・") : null;
	};
	const useWhen = phrases(candidate.useWhen);
	const avoidWhen = phrases(candidate.avoidWhen);
	const parts = [
		text(candidate.title),
		text(candidate.role),
		candidate.general === true ? "汎用の担当" : null,
		text(candidate.summary),
		useWhen ? `使うとき: ${useWhen}` : null,
		avoidWhen ? `使わないとき: ${avoidWhen}` : null,
		text(candidate.execution)
			? `execution: ${text(candidate.execution)}`
			: null,
		text(candidate.minImpact) ? `impact: ${text(candidate.minImpact)}` : null,
		Array.isArray(candidate.produces) && candidate.produces.length
			? `作るもの: ${candidate.produces.map(String).join("・")}`
			: null,
		parametersText(candidate.inputs)
			? `inputs: ${parametersText(candidate.inputs)}`
			: null,
		Array.isArray(candidate.steps) && candidate.steps.length
			? `手順: ${candidate.steps.map((step) => valueText(step) ?? "").join(" → ")}`
			: null,
		Array.isArray(candidate.targets) && candidate.targets.length
			? `target: ${(
					candidate.targets as Array<{ ref?: unknown; label?: unknown }>
				)
					.map(
						(target) =>
							`${String(target.ref)}「${lineText(String(target.label ?? ""))}」`,
					)
					.join("、")}`
			: null,
	].filter((part): part is string => !!part);
	return `- ${String(candidate.id)}: ${parts.join("。")}`;
}

/**
 * A fixed tool's result as the model reads it (the conversation input specification, section 9): text in the
 * input's form, never JSON. The search lists its candidates one per line with how to use them; the others name
 * their fields one per line.
 */
export function toolResultText(name: string, result: unknown): string {
	// A result the host drew as text already (a work check reads like the host notice).
	if (typeof result === "string") return result;
	const record =
		result && typeof result === "object" && !Array.isArray(result)
			? (result as Record<string, unknown>)
			: null;
	if (name === "find_toolchain" && record && Array.isArray(record.candidates)) {
		const lines = (record.candidates as Candidate[]).map(candidateLine);
		const unavailable = Array.isArray(record.unavailable)
			? (record.unavailable as Candidate[]).map(
					(u) =>
						`- 利用できない: ${String(u.id)}: ${lineText(String(u.title ?? ""))}${typeof u.role === "string" ? `（${lineText(u.role)}）` : ""}`,
				)
			: [];
		const rest = [
			...unavailable,
			...fieldLines({
				...record,
				candidates: undefined,
				unavailable: undefined,
			}),
		];
		return fitLines(
			lines.length ? [...lines, ...rest] : [NO_CANDIDATES, ...rest],
			RESULT_MAX_TOKENS,
		).join("\n");
	}
	if (name === "memory" && record && Array.isArray(record.items)) {
		const lines = (record.items as Array<Record<string, unknown>>).map((item) =>
			memoryItemLine(item),
		);
		return fitLines(
			lines.length ? lines : ["- 見つかりませんでした"],
			RESULT_MAX_TOKENS,
		).join("\n");
	}
	const lines = fieldLines(result);
	return lines.length
		? fitLines(lines, RESULT_MAX_TOKENS).join("\n")
		: "- なし";
}

/**
 * A call the host refused for its arguments, as the model reads it: the reason, then one line per field to repair,
 * named by its path, with what is wrong and what it may be (`- impact: required（none・create・…）`).
 */
export function refusalText(
	reason: string,
	fields: ReadonlyArray<
		Record<string, unknown> & { path: string; code: string }
	>,
): string {
	const list = (value: unknown) =>
		Array.isArray(value)
			? value.map((v) => lineText(String(v))).join("・")
			: null;
	return [
		"- refused: true",
		`- reason: ${reason}`,
		...fields.map((field) => {
			const details = [
				list(field.allowed),
				list(field.keys),
				typeof field.expected === "string"
					? `expected ${field.expected}`
					: null,
				typeof field.maximum === "number" ? `max ${field.maximum}` : null,
				typeof field.minimum === "number" ? `min ${field.minimum}` : null,
			].filter((detail): detail is string => !!detail);
			return `- ${lineText(field.path) || "arguments"}: ${field.code}${details.length ? `（${details.join("、")}）` : ""}`;
		}),
	].join("\n");
}

const MEMORY_SOURCES: Record<string, string> = {
	user_said: "本人の発言",
	inferred: "推測",
	observed: "推定",
};

/**
 * One long-term memory item: its short reference when it has one, its text, then where it came from and since when
 * (`- m1 …（本人の発言、10-20から）`). A tendency reads as an estimate, a suppressed item as one not to bring up.
 */
export function memoryItemLine(item: Record<string, unknown>): string {
	const notes = [
		item.negated === true ? "否定" : null,
		typeof item.source === "string"
			? (MEMORY_SOURCES[item.source] ?? null)
			: null,
		typeof item.since === "string" ? `${item.since.slice(5, 10)}から` : null,
		typeof item.until === "string" ? `${item.until.slice(5, 10)}まで` : null,
		item.suppressed === true ? "話題にしない" : null,
		item.inProfile === true ? "「## Memory」にある" : null,
	].filter((note): note is string => !!note);
	const ref = typeof item.ref === "string" ? `${item.ref} ` : "";
	return `- ${ref}${lineText(String(item.text ?? ""))}${notes.length ? `（${notes.join("、")}）` : ""}`;
}

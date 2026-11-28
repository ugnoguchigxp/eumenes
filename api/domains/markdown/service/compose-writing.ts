import { z } from "zod";
import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type {
	ComposeHost,
	ComposeDraft,
	ComposeMaterial,
	ComposeRequest,
} from "../contracts/compose";
import { title } from "../contracts";

const NOTES = 60;
const ref = z.string().min(1).max(160);
const selection = z.strictObject({
	action: z.enum(["search", "ask", "write"]),
	query: z.string().max(200).nullable(),
	from: z.iso.datetime({ offset: true }).nullable(),
	until: z.iso.datetime({ offset: true }).nullable(),
	first: ref.nullable(),
	notes: z.array(ref).max(NOTES),
	question: z.string().min(1).max(300).nullable(),
});
const body = z.strictObject({
	title,
	summary: z.string().trim().min(1).max(500),
	markdown: z.string().trim().min(1).max(1_048_576),
	sources: z.array(ref).min(1).max(200),
	missing: z.array(z.string().trim().min(1).max(240)).max(12),
});
export type ComposeOutcome<Receipt> = {
	receipts: Receipt[];
	searches: number;
} & ({ question: string } | { draft: ComposeDraft; markdown: string });

function collect(
	read: <T>(f: (db: Database) => T) => T,
	host: ComposeHost<unknown>["sources"],
	{ source, materials: limits }: ComposeRequest,
	plan: z.infer<typeof selection>,
	notes: ReadonlyMap<string, { at: number }>,
) {
	const materials: ComposeMaterial[] = [];
	const missing = new Set<string>();
	let size = 0;
	function take(material: ComposeMaterial) {
		const bytes = Buffer.byteLength(JSON.stringify(material));
		if (size + bytes > limits.bytes) return false;
		size += bytes;
		materials.push(material);
		if (material.truncated)
			missing.add("会話に取得上限まで読んだ発言があります");
		return true;
	}
	for (const id of new Set(plan.notes)) {
		const note = read((db) => host.note(db, source, id));
		if (!note) throw new Error("markdown_compose_source_changed");
		const at = new Date(notes.get(id)!.at).toISOString();
		if (!take({ ...note, at }))
			missing.add(`メモ「${note.label}」の本文が入力上限を超えました`);
	}
	if (plan.first) {
		let after: string | undefined;
		let complete = false;
		for (let page = 0; page < limits.historyPages; page++) {
			const result = read((db) => host.range(db, source, plan.first!, after));
			if (!result.items.every(take)) break;
			if (!result.next) {
				complete = true;
				break;
			}
			after = result.next;
		}
		if (!complete)
			missing.add("指定した会話区間の一部は取得上限により未収録です");
	}
	if (!materials.length) throw new Error("markdown_compose_no_materials");
	return { materials, missing: [...missing] };
}

/** The model chooses sources. Only material returned by the owning readers can be written. */
export async function writeComposition<Receipt>(options: {
	store: SqliteStore;
	host: ComposeHost<Receipt>;
	id: string;
	jobId: string;
	input: ComposeRequest;
	answer: string | null;
	assertCurrent(db: Database): void;
	signal: AbortSignal;
}): Promise<ComposeOutcome<Receipt>> {
	const { store, host, id, jobId, input, answer, assertCurrent, signal } =
		options;
	const { source, request, deadline, attemptMs, profile, skills } = input;
	const read = <T>(f: (db: Database) => T) =>
		store.readSnapshot((db) => {
			signal.throwIfAborted();
			assertCurrent(db);
			return { value: f(db) };
		}).value;
	const noteLimit = input.materials.notes;
	const notes = read((db) => host.sources.notes(db, source, noteLimit + 1));
	const offeredNotes = new Map(
		notes.slice(0, noteLimit).map((note) => [note.id, note]),
	);
	const candidates = new Map(
		read((db) => host.sources.search(db, source, id, { text: "" })).map(
			(item) => [item.id, item],
		),
	);
	const receipts: Receipt[] = [];
	async function complete<T>(
		phase: "select" | "write",
		schema: z.ZodType<T>,
		data: unknown,
	) {
		const result = await host.complete(
			{
				phase,
				subject: `markdown-compose:${id}-${jobId}-${receipts.length}`,
				deadline,
				attemptMs,
				profile,
				skills,
				data,
				schema: z.toJSONSchema(schema),
				assertCurrent,
			},
			signal,
		);
		const value = schema.safeParse(
			typeof result.value === "string"
				? JSON.parse(result.value)
				: result.value,
		);
		if (!value.success) throw new Error("markdown_compose_invalid_output");
		receipts.push(result.receipt);
		return value.data;
	}
	let plan: z.infer<typeof selection> | undefined;
	let searches = 0;
	for (let calls = 0; calls < input.modelCalls - 1; calls++) {
		plan = await complete("select", selection, {
			request,
			answer,
			history: [...candidates.values()],
			notes: [...offeredNotes.values()],
			searchesLeft: input.searches - searches,
		});
		if (plan.action === "ask" && plan.question)
			return { receipts, searches, question: plan.question };
		if (plan.action === "write") break;
		if (
			plan.action !== "search" ||
			searches >= input.searches ||
			!(plan.query || plan.from || plan.until)
		)
			throw new Error("markdown_compose_invalid_selection");
		const found = read((db) =>
			host.sources.search(db, source, id, {
				text: plan!.query ?? "",
				...(plan!.from ? { from: plan!.from } : {}),
				...(plan!.until ? { until: plan!.until } : {}),
			}),
		);
		for (const item of found) candidates.set(item.id, item);
		searches++;
	}
	if (
		!plan ||
		plan.action !== "write" ||
		(plan.first !== null && !candidates.has(plan.first)) ||
		plan.notes.some((id) => !offeredNotes.has(id))
	)
		throw new Error("markdown_compose_invalid_selection");
	const { materials, missing } = collect(
		read,
		host.sources,
		input,
		plan,
		offeredNotes,
	);
	if (notes.length > noteLimit)
		missing.push("候補の上限より古いメモは未確認です");
	const {
		markdown,
		sources,
		missing: uncovered,
		...output
	} = await complete("write", body, { request, answer, materials, missing });
	if (sources.some((id) => !materials.some((m) => m.id === id)))
		throw new Error("markdown_compose_invalid_sources");
	const limitations = [...new Set([...missing, ...uncovered])];
	const document = limitations.length
		? `${markdown.trimEnd()}\n\n## 未確認の範囲\n\n${limitations.map((text) => `- ${text.replace(/\s+/g, " ")}`).join("\n")}\n`
		: `${markdown.trimEnd()}\n`;
	if (Buffer.byteLength(document) > 1_048_576)
		throw new Error("markdown_compose_output_too_large");
	return {
		receipts,
		searches,
		markdown: document,
		draft: {
			...output,
			sources: [...new Set(sources)],
			missing: limitations,
			references: materials.map(({ id, kind, revision, digest }) => ({
				id,
				kind,
				revision,
				digest,
			})),
		},
	};
}

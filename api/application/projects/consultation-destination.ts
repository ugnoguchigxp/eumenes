import { z } from "zod";
import {
	rejectConsultation,
	type ConsultationRoute,
	type Projects,
} from "../../domains/projects";

type Candidates = ReturnType<Projects["consultations"]["candidates"]>;
type Candidate = Candidates[number];
function forModel(c: Candidate) {
	const {
		projectId: _p,
		requestId: _r,
		thread,
		screenFolder: _folder,
		...item
	} = c;
	return {
		...item,
		thread: !!thread,
		unassigned: !!thread && !thread.requestId,
	};
}
function group(candidates: Candidates) {
	const result: Array<
		ReturnType<typeof forModel> & {
			aliases?: Array<{ ref: string; order?: string; task?: string }>;
		}
	> = [];
	const requests = new Map<string, (typeof result)[number]>();
	for (const c of candidates) {
		const key = JSON.stringify([
			c.projectId,
			c.requestId,
			c.oldVersion,
			c.task,
		]);
		const previous = requests.get(key);
		if (!c.thread && c.requestId && previous) {
			(previous.aliases ??= []).push({
				ref: c.ref,
				order: c.order,
				task: c.task,
			});
		} else {
			const item = forModel(c);
			result.push(item);
			if (!c.thread && c.requestId) requests.set(key, item);
		}
	}
	return result;
}
const proof = z.string().min(1).max(4000);
export function destinations(
	items: Candidates,
	explicit: boolean,
	conversation = false,
) {
	const refs = (filter: (c: Candidate) => boolean) =>
		items.filter(filter).map((c) => c.ref);
	const threads = refs((c) => !!c.thread);
	const open = refs((c) => !!c.thread && !c.thread.requestId);
	const targets = refs((c) => !c.thread && !c.ambiguous && !!c.requestId);
	const current = refs((c) => !!c.selected && !!c.requestId);
	const progress = conversation
		? refs((c) => !c.thread && !!c.requestId && !!c.contact && !c.ambiguous)
		: [];
	const bind = refs(
		(c) =>
			!!c.requestId &&
			!c.thread &&
			!c.ambiguous &&
			!!c.contact &&
			!c.oldVersion,
	);
	const alternatives = [
		z.strictObject({ kind: z.literal("new") }),
		...(!explicit ? [z.strictObject({ kind: z.literal("ordinary") })] : []),
		...(threads.length
			? [
					z.strictObject({
						kind: z.literal("continue"),
						thread: z.enum(threads),
					}),
				]
			: []),
		...(targets.length
			? [
					z.strictObject({
						kind: z.literal("request"),
						target: z.enum(targets),
						evidence: proof,
					}),
				]
			: []),
		...(current.length
			? [z.strictObject({ kind: z.literal("view"), target: z.enum(current) })]
			: []),
		...(progress.length
			? [
					z.strictObject({
						kind: z.literal("progress"),
						target: z.enum(progress),
					}),
				]
			: []),
		...(open.length && bind.length
			? [
					z.strictObject({
						kind: z.literal("bind"),
						thread: z.enum(open),
						target: z.enum(bind),
						evidence: proof,
					}),
				]
			: []),
		z.strictObject({
			kind: z.literal("clarify"),
			candidates: items.length
				? z.array(z.enum(items.map((c) => c.ref))).max(32)
				: z.array(z.string()).max(0),
		}),
	];
	const schema = z.strictObject({ destination: z.union(alternatives) });
	function decode(value: unknown, input: string): ConsultationRoute {
		const d = schema.parse(value).destination;
		const base = {
			route: "project",
			consultation: "new",
			targetRefs: [],
		} as const;
		if ("evidence" in d && (!d.evidence.trim() || !input.includes(d.evidence)))
			rejectConsultation("quote_mismatch", "project_intent_unavailable");
		switch (d.kind) {
			case "ordinary":
				return { route: "ordinary", consultation: "new", targetRefs: [] };
			case "new":
				return { ...base, targetRefs: [] };
			case "continue":
				return { ...base, consultation: "continue", targetRefs: [d.thread] };
			case "request":
				return { ...base, targetRefs: [d.target], targetEvidence: d.evidence };
			case "view":
				return { ...base, targetRefs: [d.target], selectionOnly: true };
			case "progress":
				return { ...base, targetRefs: [d.target], progressOnly: true };
			case "bind":
				return {
					...base,
					consultation: "continue",
					targetRefs: [d.thread, d.target],
					targetEvidence: d.evidence,
				};
			case "clarify":
				if (new Set(d.candidates).size !== d.candidates.length)
					rejectConsultation(
						"duplicate_reference",
						"project_intent_unavailable",
					);
				return {
					route: "clarify",
					consultation: "clarify",
					targetRefs: d.candidates,
				};
		}
	}
	return { choices: group(items), schema, decode };
}

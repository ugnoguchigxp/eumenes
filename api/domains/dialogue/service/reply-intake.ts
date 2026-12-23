import type { GenerateInput } from "./context";
import { StaleAnswerInput } from "../../inference";
import type { Messages } from "../../inference/contracts";
import { systemContext } from "../../../infrastructure/system-context";
import type { LogDecision } from "./conversation-log";
import type { ConversationOperations } from "./conversation-operations";
import { dataText } from "./input-text";
import { strictInputs, parseChoice } from "./routed-choice";

type Branch = {
	properties: Record<string, Record<string, unknown>>;
	required?: string[];
};
type Ref = { id: string; text: string };
type Context = {
	launchers?: readonly {
		id: string;
		title: string;
		label: string;
		toolchainId?: string;
	}[];
	history: (Ref & { speaker: string; madeMinutesAgo?: number })[];
	following: Ref[];
	proposalRef?: string;
	user: string;
	assignees?: readonly { id: string; title: string; summary: string }[];
	conversationOperations?: ConversationOperations;
	[name: string]: unknown;
};
/** Export only offered operations. Candidate membership is checked against the *sent* table. */
export function replyVariants(schema: Record<string, unknown>) {
	const variants: LogDecision["variants"] = {};
	const branches = schema.anyOf as Branch[];
	const schemaHasNotes = branches.some((b) =>
		(b.properties.choice!.enum as string[]).includes("note_show"),
	);
	for (const branch of branches) {
		const { choice, ...properties } = branch.properties;
		const names = choice?.enum as string[];
		if (names.includes("reply")) continue;
		// Keep the shape stable from the first turn. A project uses only this utterance.
		if (properties.authority && !names.includes("project"))
			properties.contextRefs = { type: "array", items: { type: "string" } };
		if (properties.noteId) properties.noteId = { type: "string" };
		if (properties.developmentId) properties.developmentId = { type: "string" };
		if (names.includes("open_artifact") && properties.query && schemaHasNotes)
			properties.query = {
				...properties.query,
				description: systemContext(
					"dialogue.contexts.local.launcher-query",
					{},
				),
			};
		const form = strictInputs({ properties, required: branch.required });
		if (!form) throw new Error("invalid_intake_schema");
		for (const name of names) variants[name] = form;
	}
	return variants;
}
function expandChoice(
	refs: Map<string, string>,
	value: ReturnType<typeof parseChoice>,
) {
	function resolve(ref: unknown, pattern: RegExp) {
		if (typeof ref !== "string" || !pattern.test(ref)) return null;
		return refs.get(ref) ?? null;
	}
	if (!value) return null;
	if (value.contextRefs !== undefined) {
		if (!Array.isArray(value.contextRefs)) return null;
		const ids = value.contextRefs.map((r) => resolve(r, /^[hf]/));
		if (ids.includes(null)) return null;
		if (ids.length) value.contextRefs = ids;
		else delete value.contextRefs;
	}
	if (value.noteId !== undefined) {
		const id = resolve(value.noteId, /^n/);
		if (!id) return null;
		value.noteId = id;
	}
	if (value.developmentId !== undefined) {
		const id = resolve(value.developmentId, /^d/);
		if (!id) return null;
		value.developmentId = id;
	}
	if (value.basisRef !== undefined) {
		const id = resolve(value.basisRef, /^h/);
		if (!id) return null;
		value.basisRef = id;
	}

	return value;
}

/** The two-stage route sends its own evidence and retains the original ids only on the host. */
export function silentIntake(context: Context) {
	const refs = new Map<string, string>();
	const offer = <T extends { id: string }>(kind: string, rows: T[]) =>
		rows.map(({ id, ...rest }, index) => {
			const alias = kind + (index + 1);
			refs.set(alias, id);
			return { id: alias, ...rest };
		});
	const { launchers, features, conversationOperations, proposalRef, ...rest } =
		context;
	const history = offer("h", context.history);
	const following = offer("f", context.following);
	return {
		data: {
			launchers,
			features,
			...rest,
			history,
			following,
			proposalRef: history.find((entry) => refs.get(entry.id) === proposalRef)
				?.id,
			conversationOperations: conversationOperations
				? {
						...conversationOperations,
						notes: offer("n", [...conversationOperations.notes]),
						development:
							conversationOperations.development &&
							offer("d", [...conversationOperations.development]),
					}
				: undefined,
		},
		expand: (value: ReturnType<typeof parseChoice>) =>
			expandChoice(refs, value),
	};
}

export function replyIntake(
	context: Context,
	schema: Record<string, unknown>,
	ids: NonNullable<GenerateInput["codexLog"]>,
	owner: string,
	words: string[],
) {
	const {
		history,
		following,
		proposalRef,
		user,
		conversationOperations,
		launchers,
		features,
		...rest
	} = context;
	const refs = new Map<string, string>();
	const shown = new Set<string>();
	let selected: ReturnType<typeof parseChoice> = null;
	let decided = false;
	let extraWords = false;
	let offered: unknown[] = [];
	const entry: LogDecision = {
		catalog: {
			launchers: launchers?.map(({ label, ...item }) =>
				label === item.title ? item : { ...item, label },
			),
			features,
		},
		offeredNotes(notes) {
			if (Array.isArray(notes)) offered = notes;
		},
		instructions: [
			systemContext("dialogue.contexts.local.reply-intake", {}),
			systemContext("dialogue.contexts.local.interaction-intent", {}),
			...(context.assignees?.length
				? [systemContext("dialogue.contexts.local.registered-assignees", {})]
				: []),
		].join("\n"),
		variants: replyVariants(schema),
		data(sent: Messages, extra: Messages, offset: number) {
			refs.clear();
			shown.clear();
			extraWords = extra.some((e) => e.role === "user");
			const n = sent.length;
			const historyRefs: Record<string, number> = {};
			const historyMinutesAgo: Record<string, number> = {};
			const followingRefs: Record<string, number> = {};
			let proposal: string | undefined;
			const own = ids.current.indexOf(owner);
			if (
				own < 0 ||
				words.length !== ids.current.length ||
				!words[own]?.startsWith(user)
			)
				throw new StaleAnswerInput();
			const admitted = n ? ids.history.slice(-n) : [];
			for (const [j, line] of history.entries()) {
				const past = admitted.indexOf(line.id);
				const pending = ids.current.indexOf(line.id);
				const index = past >= 0 ? past : pending >= 0 ? n + pending : -1;
				const message =
					past >= 0
						? sent[past]
						: pending >= 0
							? { role: "user", content: dataText(words[pending]!) }
							: null;
				if (
					!message ||
					message.role !== (line.speaker === "user" ? "user" : "assistant") ||
					!message.content.startsWith(dataText(line.text))
				)
					continue;
				const alias = "h" + (j + 1);
				refs.set(alias, line.id);
				shown.add(line.id);
				historyRefs[alias] = index + offset;
				if (line.madeMinutesAgo !== undefined)
					historyMinutesAgo[alias] = line.madeMinutesAgo;
				if (line.id === proposalRef) proposal = alias;
			}
			for (const [i, line] of following.entries()) {
				const index = ids.current.indexOf(line.id);
				if (index <= own || !words[index]?.startsWith(line.text))
					throw new StaleAnswerInput();
				const alias = "f" + (i + 1);
				refs.set(alias, line.id);
				followingRefs[alias] = offset + n + index;
			}
			const notes = conversationOperations?.notes.map(({ id, ...item }, i) => {
				const alias = "n" + (i + 1);
				refs.set(alias, id);
				const same = offered.findIndex(
					(note) =>
						note &&
						typeof note === "object" &&
						"id" in note &&
						note.id === id &&
						"title" in note &&
						note.title === item.title &&
						"summary" in note &&
						note.summary === item.summary &&
						"madeMinutesAgo" in note &&
						note.madeMinutesAgo === item.madeMinutesAgo,
				);
				return same < 0
					? { ...item, id: alias }
					: { id: alias, agencyNote: same };
			});
			const development = conversationOperations?.development?.map(
				({ id, ...item }, i) => {
					const alias = "d" + (i + 1);
					refs.set(alias, id);
					return { ...item, id: alias };
				},
			);
			return {
				...rest,
				history: historyRefs,
				...(Object.keys(historyMinutesAgo).length ? { historyMinutesAgo } : {}),
				proposalRef: proposal,
				user: offset + n + own,
				following: followingRefs,
				conversationOperations: conversationOperations
					? { ...conversationOperations, notes, development }
					: undefined,
			};
		},
		receive(raw) {
			selected = null;
			decided = true;
			const value = parseChoice(JSON.stringify(raw));
			if (extraWords) throw new StaleAnswerInput();
			selected = expandChoice(refs, value);
		},
		completed: () => decided,
	};
	return {
		entry,
		shown,
		result: (): ReturnType<typeof parseChoice> =>
			decided ? selected : { choice: "reply" },
	};
}

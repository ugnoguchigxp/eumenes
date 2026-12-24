import type { Database } from "bun:sqlite";
import type { ConversationService } from "../../conversation";
import { sha256Hex } from "../../../infrastructure/digest";
import type { AgentProof, FactRow } from "../repository/agent-facts";

export type Appearance = { form?: string; traits?: string; variant?: string };
export const legacyForm = "AIメイドさん";
export const clean = (s: string) => s.trim().replace(/[\r\n]+/gu, " ");
export const formKey = (form: string) =>
	sha256Hex(clean(form).normalize("NFKC").toLowerCase());
export const legacyFormKey = formKey(legacyForm);
// Before 0022 only the default avatar had a nickname and its indexed form key was empty.
export const aliasKeyForForm = (key: string) =>
	!key || key === legacyFormKey ? "glb-maid" : "alias:" + key;

/** Exact answers take priority. Admit different appearances before adding more examples of the same one. */
export function sampleOrder(rows: FactRow[], pictures: Set<string>) {
	const exact: FactRow[] = [],
		groups = new Map<string, FactRow[]>();
	for (const row of rows) {
		if (!row.active) continue;
		if (pictures.has(row.picture)) {
			exact.push(row);
			continue;
		}
		const bucket = groups.get(row.form_key) ?? [];
		if (bucket.length < 4) bucket.push(row);
		groups.set(row.form_key, bucket);
	}
	const ranked = Array.from(groups.values());
	for (let i = 0; i < 4; i++) {
		for (const group of ranked) {
			if (exact.length >= 24) return exact;
			if (group[i]) exact.push(group[i]!);
		}
	}
	return exact;
}

export function describeAppearance(a: Appearance) {
	return [
		a.form && "自分の姿「" + a.form + "」",
		a.traits && "目印候補「" + a.traits + "」",
		a.variant && "その絵での装い・表現「" + a.variant + "」",
	]
		.filter(Boolean)
		.join(" ");
}

/** A later explanation can reuse an observation only from an adopted answer to this very image. */
function observation(
	db: Database,
	conversation: ConversationService,
	conversationId: string,
	image: { id: string; attachment: string },
	words: string[],
	blocked: (db: Database, ids: string[]) => Iterable<string>,
) {
	const recent = conversation.input.latestUtterancesInTransaction(
		db,
		conversationId,
		16,
	);
	for (const line of recent.toReversed()) {
		const id = line.messageId;
		if (!id || line.speaker !== "agent" || line.screenScope) continue;
		const refs = conversation.imageReferencesInTransaction(db, id);
		if (
			!refs.some(
				(r) =>
					r.answerEvidence &&
					r.messageId === image.id &&
					r.attachmentIds.includes(image.attachment),
			)
		)
			continue;
		const source = conversation.sourceInTransaction(db, id);
		if (
			source.state !== "available" ||
			source.message.role !== "assistant" ||
			source.message.conversationId !== conversationId ||
			!words.every((w) => source.message.text.includes(w)) ||
			new Set(blocked(db, [id])).size
		)
			continue;
		return {
			id,
			revision: source.revision,
			start: 0,
			end: source.message.text.length,
			attachment: "observation",
		};
	}
}

/** A visual description supplies clues, never evidence that someone is the agent. */
export function appearanceOf(input: {
	db: Database;
	conversation: ConversationService;
	conversationId: string;
	blocked: (db: Database, ids: string[]) => Iterable<string>;
	claim: Appearance & { quote: string; alias?: string; negated?: boolean };
	image?: { id: string; attachment: string };
	direct: boolean;
	proof: AgentProof[];
	prior?: Appearance;
	picture: string;
}): Appearance {
	const { claim, image, proof, prior, picture } = input;
	const form = clean(
		claim.form ?? prior?.form ?? (claim.alias ? legacyForm : ""),
	);
	if (form.length > 60) throw Error("invalid_form");
	if (claim.negated) return {};
	const traits = clean(claim.traits ?? "");
	const variant = clean(claim.variant ?? "");
	if (
		(variant && !traits) ||
		traits.length > 160 ||
		variant.length > 80 ||
		(traits && (!form || claim.alias))
	)
		throw Error("invalid_form");
	const words = [traits, variant].filter((w) => w && !claim.quote.includes(w));
	if (words.length && !(input.direct && image)) {
		const from =
			image &&
			observation(
				input.db,
				input.conversation,
				input.conversationId,
				image,
				words,
				input.blocked,
			);
		if (!from) throw Error("invalid_observation");
		proof.push(from);
	}
	if (
		!picture &&
		!claim.alias &&
		(!traits || !form || (!prior?.form && !claim.quote.includes(form)))
	)
		throw Error("invalid_form");
	return {
		...(form ? { form } : {}),
		...(traits ? { traits } : {}),
		...(variant ? { variant } : {}),
	};
}

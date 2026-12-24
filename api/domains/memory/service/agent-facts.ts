import {
	type Appearance,
	appearanceOf,
	aliasKeyForForm,
	legacyFormKey,
	formKey,
	clean,
	legacyForm,
	sampleOrder,
	describeAppearance,
} from "./agent-forms";
import type { Database } from "bun:sqlite";
import type { ConversationService } from "../../conversation";
import { sha256Hex } from "../../../infrastructure/digest";
import type { createReferenceInputs } from "./reference-input";
import {
	factRows,
	recordAgentUse,
	factSource,
	writeFact,
	evidenceIds,
	invalidateEvidence,
	recordsForMessages,
	purgeAgentFacts,
	type AgentProof,
} from "../repository/agent-facts";
import type { AgentFactTarget, ForgetInput, ForgetPurge } from "../contracts";

type Image = {
	id: string;
	attachment: string;
	digest: string;
	revision: string;
	ordinal: number;
};
type Fact = Appearance & {
	ref: string;
	source: string;
	recordId: string;
	picture: string;
	alias?: string;
	negated?: boolean;
	person: string;
	description: string;
};
type Claim = Appearance & {
	image?: string;
	person?: string;
	alias?: string;
	negated?: boolean;
	agentRef?: string;
	quote: string;
};
type View = {
	owner: string;
	conversationId: string;
	images: Record<string, Image>;
	versions: Record<string, string>;
	all?: boolean;
	facts: Fact[];
	enabled: boolean;
};
type Deps = {
	conversation: ConversationService;
	records: ReturnType<typeof createReferenceInputs>;
	enabled(db: Database): boolean;
	blocked(db: Database, ids: string[]): Iterable<string>;
	forget(db: Database, input: ForgetInput): { blockedMessageIds: string[] };
};

const fail = (reason: string): never => {
	throw new Error(reason);
};
const identity = (picture: string, person: string) =>
	sha256Hex(JSON.stringify([picture, person.normalize("NFKC").trim()]));
const version = (rows: ReturnType<typeof factRows>) =>
	Object.fromEntries(rows.map((row) => [row.slot, row.generation]));

type Selection = Pick<AgentFactTarget, "form" | "person" | "image">;

/** Resolution can narrow a request, never discard an explicit constraint. */
function matches(view: View, fact: Fact, { form, image, person }: Selection) {
	return (
		(!form || (!!fact.form && formKey(form) === formKey(fact.form))) &&
		(!image || view.images[image]?.digest === fact.picture) &&
		(!person || clean(person) === fact.person)
	);
}

/** Identify aliases by slot without opening a disabled memory's records. */
function aliasSlot(
	db: Database,
	owner: string,
	enabled: boolean,
	form?: string,
) {
	const key = form && formKey(form);
	const rows = factRows(db, owner, [""]).filter(
		(row) =>
			(!enabled || row.active) &&
			row.slot === identity(aliasKeyForForm(key || row.form_key), ""),
	);
	if (rows.length !== 1) return fail("agent_ref_required");
	return rows[0]!;
}

function forgetAgentFact(
	deps: Deps,
	owner: string,
	current: (db: Database, snapshot: View) => boolean,
	db: Database,
	snapshot: View,
	agentRef?: string,
	image?: string,
	person?: string,
	form?: string,
	wholeForm = false,
) {
	if (snapshot.owner !== owner) return fail("unknown_agent_ref");
	if (!current(db, snapshot)) return fail("memory_stale");
	if (wholeForm) {
		if (!form || image || person || agentRef || !clean(form))
			return fail("invalid_form");
		const key = formKey(form);
		if (
			snapshot.enabled &&
			!snapshot.facts.some((f) => f.form && formKey(f.form) === key)
		)
			return fail("unknown_agent_ref");
		const rows = factRows(db, owner).filter(
			(r) =>
				r.form_key === key ||
				(!r.form_key && r.slot === identity(aliasKeyForForm(key), "")),
		);
		if (!rows.length) return fail("unknown_agent_ref");
		if (
			snapshot.enabled &&
			rows.some((r) => r.active && r.generation !== snapshot.versions[r.slot])
		)
			return fail("memory_stale");
		return forgetRecords(
			deps,
			db,
			snapshot,
			rows.map((r) => r.record_id),
		);
	}
	let recordId: string | undefined;
	if (agentRef === "alias") {
		if (image || person) return fail("target_mismatch");
		const row = aliasSlot(db, owner, snapshot.enabled, form);
		if (
			snapshot.enabled &&
			!snapshot.facts.some((f) => f.alias && f.source === factSource(row))
		)
			return fail("unknown_agent_ref");
		recordId = row.record_id;
	} else if (snapshot.enabled) {
		const fact = snapshot.facts.find((f) => f.ref === agentRef);
		if (fact) {
			if (!matches(snapshot, fact, { form, image, person }))
				return fail("target_mismatch");
			recordId = factRows(db, owner, [fact.picture]).find(
				(r) => factSource(r) === fact.source,
			)?.record_id;
		}
	} else {
		const picture =
			image && Object.hasOwn(snapshot.images, image)
				? snapshot.images[image]
				: undefined;
		if (agentRef || !picture || !person?.trim())
			return fail("agent_ref_required");
		const slot = identity(picture.digest, clean(person));
		const row = factRows(db, owner, [picture.digest]).find(
			(r) => r.slot === slot,
		);
		if (form && row?.form_key !== formKey(form)) return fail("target_mismatch");
		recordId = row?.record_id;
	}
	if (!recordId)
		return fail(agentRef ? "unknown_agent_ref" : "agent_ref_required");
	return forgetRecords(deps, db, snapshot, [recordId]);
}
function forgetRecords(
	deps: Deps,
	db: Database,
	snapshot: View,
	ids: string[],
) {
	const messageIds = [
		...new Set(ids.flatMap((id) => evidenceIds(db, id, true))),
	];
	return deps.forget(db, {
		conversationId: snapshot.conversationId,
		messageIds,
		itemIds: [],
		derived: {
			"memory.records": ids,
			"memory.agent.selection": ids,
		},
	});
}

const relation = (person: string, negated: boolean) =>
	person + (negated ? "はあなたではない" : "はあなたを描いた姿");

function readContent(content: string, hasPicture: boolean) {
	const saved = JSON.parse(content) as Pick<
		Fact,
		| "person"
		| "description"
		| "alias"
		| "traits"
		| "variant"
		| "form"
		| "negated"
	>;
	if (saved.alias && !saved.form) saved.form = legacyForm;
	// 0020 stored only a host-generated relation. Accept only the exact legacy serialization.
	if (
		hasPicture &&
		saved.negated === undefined &&
		!saved.form &&
		!saved.traits
	) {
		if (saved.description === relation(saved.person, false))
			saved.negated = false;
		else if (saved.description === relation(saved.person, true))
			saved.negated = true;
	}
	return saved;
}

function readFacts(
	records: Deps["records"],
	db: Database,
	rows: ReturnType<typeof factRows>,
	images: View["images"],
	options: { all?: boolean; query?: string },
) {
	const facts: Fact[] = [];
	const query = options.query?.normalize("NFKC").toLowerCase();
	for (const row of options.all
		? rows
		: sampleOrder(rows, new Set(Object.values(images).map((a) => a.digest)))) {
		if (!row.active) continue;
		const record = records.readRecordInTransaction(db, {
			recordId: row.record_id,
			revision: row.revision,
		});
		if (!record || record.record.currentRevision !== row.revision) continue;
		const data = readContent(record.content, !!row.picture);
		if (
			query &&
			!data.description.normalize("NFKC").toLowerCase().includes(query)
		)
			continue;
		facts.push({
			ref: "s" + row.serial,
			source: factSource(row),
			recordId: row.record_id,
			picture: row.picture,
			...data,
		});
	}

	return facts;
}

function factContent(
	picture: string,
	person: string,
	args: Claim,
	appearance: Appearance,
) {
	const form = appearance.form ?? legacyForm;
	const description = picture
		? [relation(person, !!args.negated), describeAppearance(appearance)]
				.filter(Boolean)
				.join(" ")
		: args.alias
			? form + "の愛称は" + clean(args.alias)
			: describeAppearance(appearance);
	return JSON.stringify({
		person,
		description,
		...appearance,
		...(picture ? { negated: !!args.negated } : {}),
		...(args.alias ? { alias: clean(args.alias) } : {}),
	});
}

function preserveExample(
	content: string,
	args: Claim,
	appearance: Appearance,
	hasPicture: boolean,
	mode: "remember" | "teach",
) {
	const saved = readContent(content, hasPicture);
	const sameForm =
		!appearance.form ||
		!saved.form ||
		formKey(saved.form) === formKey(appearance.form);
	if (saved.alias && saved.alias === args.alias && sameForm) return true;
	if (hasPicture && saved.negated === true && args.negated) return true;
	const positive =
		hasPicture && !args.negated && saved.negated === false && sameForm;
	// A less detailed reiteration must not erase a more informative example.
	if (
		positive &&
		!appearance.traits &&
		(saved.traits || (saved.form && !appearance.form))
	)
		return true;
	const enrichment =
		positive && !saved.traits && (!saved.form || !!appearance.traits);
	if (mode === "remember" && !enrichment) return fail("correction_required");
	return false;
}

export function createAgentFacts(deps: Deps) {
	const { conversation, records } = deps;
	const { principal, scopeKey } = conversation.ownerScope();
	const owner = JSON.stringify([principal, scopeKey, "conversation"]);
	conversation.addCorrectHook(invalidateEvidence);
	conversation.addRetractHook(invalidateEvidence);

	function source(db: Database, id: string, conversationId: string) {
		const found = conversation.sourceInTransaction(db, id);
		if (
			found.state !== "available" ||
			found.principal !== principal ||
			found.scopeKey !== scopeKey ||
			found.message.conversationId !== conversationId ||
			found.message.role !== "user" ||
			found.message.presentation === "artifact" ||
			new Set(deps.blocked(db, [id])).size
		)
			return null;
		return found;
	}
	function view(
		db: Database,
		conversationId: string,
		labels: Record<string, string>,
		options: { all?: boolean; query?: string } = {},
	): View {
		const images: Record<string, Image> = {};
		const enabled = deps.enabled(db);
		const empty = {
			owner,
			conversationId,
			images,
			versions: {},
			facts: [],
			enabled,
		};
		for (const [label, id] of Object.entries(labels)) {
			const item = source(db, id, conversationId);
			if (!item) continue;
			item.message.attachments?.forEach((a, i) => {
				images[label + "i" + (i + 1)] = {
					id,
					attachment: a.id,
					digest: a.digest,
					revision: item.revision,
					ordinal: item.ordinal,
				};
			});
		}
		if (!enabled) return empty;
		const rows = factRows(
			db,
			owner,
			options.all
				? undefined
				: ["", ...Object.values(images).map((a) => a.digest)],
			true,
		);
		const facts = readFacts(records, db, rows, images, options);
		return { ...empty, all: options.all, versions: version(rows), facts };
	}
	function current(db: Database, snapshot: View) {
		if (snapshot.owner !== owner || deps.enabled(db) !== snapshot.enabled)
			return false;
		const images = Object.values(snapshot.images);
		const checked = new Set<string>();
		for (const image of images) {
			if (checked.has(image.id)) continue;
			if (
				source(db, image.id, snapshot.conversationId)?.revision !==
				image.revision
			)
				return false;
			checked.add(image.id);
		}
		if (!snapshot.enabled) return true;
		const rows = factRows(
			db,
			owner,
			snapshot.all ? undefined : ["", ...images.map((a) => a.digest)],
			true,
		);
		return JSON.stringify(version(rows)) === JSON.stringify(snapshot.versions);
	}
	function save(
		db: Database,
		snapshot: View,
		messageId: string,
		args: Claim,
		mode: "remember" | "correct" | "teach",
		observedAttachment?: string,
	) {
		const { conversationId } = snapshot;
		if (!snapshot.enabled || !deps.enabled(db) || snapshot.owner !== owner)
			return fail("memory_unavailable");
		const user = source(db, messageId, conversationId);
		const quote = args.quote.trim();
		if (
			!user ||
			!quote ||
			quote.length > 1024 ||
			!user.message.text.includes(quote)
		)
			return fail("invalid_source");
		const start = user.message.text.indexOf(quote);
		const proof: AgentProof[] = [
			{
				id: messageId,
				revision: user.revision,
				start,
				end: start + quote.length,
				attachment: "",
			},
		];
		const target = snapshot.facts.find((f) => f.ref === args.agentRef);
		if (
			args.alias &&
			!args.form &&
			!target &&
			factRows(db, owner, [""], true).some(
				(row) => row.active && row.form_key && row.form_key !== legacyFormKey,
			)
		)
			return fail("invalid_form");
		if (args.agentRef && !target) return fail("unknown_agent_ref");
		const image =
			args.image && Object.hasOwn(snapshot.images, args.image)
				? snapshot.images[args.image]
				: undefined;
		if (args.image && !image) return fail("unknown_image");
		const person = clean(args.person ?? target?.person ?? "");
		const picture = image?.digest ?? target?.picture ?? "";
		if (target && (target.picture !== picture || target.person !== person))
			return fail("target_mismatch");
		if (picture) {
			if (
				!person ||
				person.length > 60 ||
				args.alias ||
				(mode === "correct" && args.negated === undefined && !args.traits)
			)
				return fail("invalid_person");
			if (image) {
				const origin = source(db, image.id, conversationId);
				if (
					!origin ||
					origin.ordinal > user.ordinal ||
					origin.revision !== image.revision ||
					!origin.message.attachments?.some(
						(a) => a.id === image.attachment && a.digest === picture,
					)
				)
					return fail("unknown_image");
				proof.push({
					id: image.id,
					revision: image.revision,
					start: 0,
					end: 0,
					attachment: image.attachment,
				});
			}
		} else if (args.alias !== undefined || !args.traits) {
			if (
				!args.alias?.trim() ||
				args.alias.length > 60 ||
				!quote.includes(args.alias) ||
				person ||
				args.negated
			)
				return fail("invalid_alias");
		} else if (person || args.negated || target?.alias)
			return fail("invalid_form");
		if (target && !picture && Boolean(target.alias) !== Boolean(args.alias))
			return fail("target_mismatch");
		const appearance = appearanceOf({
			db,
			conversation,
			conversationId,
			blocked: deps.blocked,
			claim: args,
			image,
			direct: !!observedAttachment && image?.attachment === observedAttachment,
			proof,
			prior: target,
			picture,
		});
		const form = appearance.form ?? legacyForm;
		if (
			target &&
			!picture &&
			target.form &&
			formKey(target.form) !== formKey(form)
		)
			return fail("target_mismatch");
		const slot = identity(
			picture ||
				(args.alias
					? aliasKeyForForm(formKey(form))
					: "traits:" + formKey(form)),
			person,
		);
		const row = factRows(db, owner, [picture]).find((r) => r.slot === slot);
		if (
			target
				? !row || factSource(row) !== target.source
				: row?.generation !== snapshot.versions[slot]
		)
			return fail("memory_stale");
		if (mode === "correct" && !row) return fail("unknown_agent_ref");
		if (
			row &&
			mode === "teach" &&
			evidenceIds(db, row.record_id, true).some((id) => {
				const earlier = conversation.sourceInTransaction(db, id);
				return earlier.state === "available" && earlier.ordinal > user.ordinal;
			})
		)
			return fail("memory_stale");
		if (
			row &&
			mode === "teach" &&
			row.active &&
			evidenceIds(db, row.record_id, true).includes(messageId)
		)
			return;
		const content = factContent(picture, person, args, appearance);
		const previous = row
			? records.readRecordInTransaction(db, {
					recordId: row.record_id,
					revision: row.revision,
				})
			: null;
		if (row && !previous) return fail("memory_stale");
		if (
			previous &&
			row?.active &&
			previous.content === content &&
			evidenceIds(db, row.record_id).includes(messageId)
		)
			return;
		if (
			previous &&
			row?.active &&
			mode !== "correct" &&
			previous.content !== content &&
			preserveExample(previous.content, args, appearance, !!picture, mode)
		)
			return;
		const ref = records.captureRecordInTransaction(db, {
			origin: previous?.record.origin ?? {
				namespace: "conversation",
				kind: "agent-fact",
				id: crypto.randomUUID(),
			},
			mediaType: "application/json",
			content,
		});
		writeFact(
			db,
			owner,
			slot,
			picture,
			ref,
			proof,
			appearance.form ? formKey(appearance.form) : "",
			!!appearance.traits || (!!picture && !!appearance.form),
		);
	}

	return {
		view,
		current,
		recordUse: recordAgentUse,
		save,
		matches,
		forget: forgetAgentFact.bind(null, deps, owner, current),
		plan(
			db: Database,
			input: Pick<ForgetInput, "messageIds" | "derived">,
		): Record<string, readonly string[]> {
			const ids =
				input.derived?.["memory.agent.selection"] ??
				recordsForMessages(db, input.messageIds);
			return ids.length ? { "memory.records": ids } : {};
		},
		purge(db: Database, input: ForgetPurge) {
			purgeAgentFacts(db, input.derived["memory.records"] ?? []);
		},
	};
}

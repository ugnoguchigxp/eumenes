import type { Database } from "bun:sqlite";
import type { AgencyHostDeps } from "./host-types";
import { acceptBackgroundAdoptions } from "./background-adoption";
import {
	agendaSources,
	assignmentSources,
	baseRef,
	type AgendaNote,
	type AgendaResearchTicket,
} from "../../domains/dialogue";
import { currentRef } from "./always-on-recall";
import { cancelThinking } from "./always-on-thinking";
import { createSourceLooks, type LookPass } from "./always-on-looks";
import {
	agendaEnvelope,
	agendaRecord,
	citableNotes,
	noteRef,
	type AgendaScope,
} from "./always-on-scope";

/** What a transaction changes in a scope before the scope itself does (a returned work, adopted atomically). */
export type ScopePatch = {
	tickets: AgendaResearchTicket[];
	notes: AgendaNote[];
	/** Items that no longer need to be restored as pending. */
	closedItems?: Set<string>;
	settled?: Map<string, { note: AgendaNote | null; at: number }>;
};

function createReferenceWithdrawal(deps: AgencyHostDeps, now: () => number) {
	/** Drops what rests on `refs` from the running agent, the held tickets and the notes. */
	return function forgetRefs(c: AgendaScope, refs: Iterable<string>) {
		const set = new Set(refs);
		const gone = (list: readonly string[]) =>
			list.some((ref) => set.has(ref) || set.has(baseRef(ref)));
		const view = c.agent.view();
		// A corrected line is `<id>:c<seq>` for the agent: it goes with the message.
		const aliases = [
			...view.said.map((s) => s.id),
			...view.items.flatMap((i) => i.refs),
		].filter((ref) => set.has(baseRef(ref)));
		// A note the list let go is forgotten with the words it read, as one it holds.
		const lost = citableNotes(c).filter((n) =>
			gone([...n.refs, ...(n.inputs ?? [])]),
		);
		const lostRefs = new Set(lost.map((n) => `note:${n.id}`));
		// An assignment rests on the user's words it was asked in: with them it goes, with its item and its ticket.
		const lostAssignments = new Set(
			[...c.assignments.values()]
				.filter((a) => gone(assignmentSources(a)))
				.map((a) => a.itemId),
		);
		const lostTickets = new Set(
			c.tickets.filter(
				(t) =>
					gone([...t.refs, ...t.inputs]) ||
					t.refs.some((r) => lostRefs.has(r)) ||
					lostAssignments.has(t.itemId),
			),
		);
		c.agent.forget([
			...set,
			...aliases,
			...lostRefs,
			...lostAssignments,
			...[...lostTickets].map((ticket) => ticket.itemId),
		]);
		for (const itemId of lostAssignments) c.assignments.delete(itemId);
		if (lostTickets.size || lostAssignments.size) c.agent.infoChanged(now());
		// A records pass in flight is not kept (it read the words as they were).
		c.forgetSeq++;
		// Thoughts carry no refs: any forget takes them all off the screen.
		delete c.lastRejection;
		cancelThinking(c);
		delete c.thinking.last;
		if (c.thoughts.length) {
			c.thoughts = [];
			c.thoughtsChanged();
		}
		c.notes = c.notes.filter((n) => !lostRefs.has(`note:${n.id}`));
		c.retired = c.retired.filter((n) => !lostRefs.has(`note:${n.id}`));
		if (lost.length)
			deps.noteDocuments?.forget(
				c.id,
				lost.map((n) => n.id),
			);
		c.tickets = c.tickets.filter((t) => !lostTickets.has(t));
		for (const ticket of lostTickets) {
			c.assignments.delete(ticket.itemId);
			c.observed.delete(ticket.id);
		}
		for (const [key, refusal] of c.researchRefusals)
			if (gone(refusal.sources)) c.researchRefusals.delete(key);
		// A line told while the user was away goes with its message and with what it rested on.
		c.awayMaterials = c.awayMaterials.filter(
			(m) =>
				!gone([m.messageId, ...m.refs]) && !m.refs.some((r) => lostRefs.has(r)),
		);
		for (const [item, done] of c.finished)
			if (done.note && lost.some((n) => n.id === done.note!.id))
				c.finished.delete(item);
		c.revision++;
	};
}

export function createAgendaCheckpoints(input: {
	deps: AgencyHostDeps;
	convs: Map<string, AgendaScope>;
	now(): number;
	hostDigest: string;
	/** The revision of each scope as last saved (the host keeps it); a scope at another revision is dirty. */
	persisted: ReadonlyMap<string, number>;
	feed(): { cursor: number; activeId: string | null };
	saved(captures: { id: string; revision: number }[], cursor: number): void;
	invalidate(c: AgendaScope): void;
}) {
	const { deps, convs, now, hostDigest, persisted, feed, saved, invalidate } =
		input;

	const looks = createSourceLooks(deps, now);

	const forgetRefs = createReferenceWithdrawal(deps, now);
	function saveInTransaction(db: Database, patch?: Map<string, ScopePatch>) {
		for (const c of convs.values()) {
			const change = patch?.get(c.id);
			if (patch && !change && persisted.get(c.id) === c.revision) continue;
			const record = agendaRecord(c, hostDigest, now());
			if (change) {
				const original = record.snapshot as ReturnType<typeof agendaEnvelope>;
				const snapshot = {
					...original,
					tickets: change.tickets,
					notes: change.notes,
				};
				// A crash between adoption and the in-memory researchReturned must never restore a queued execution.
				const closed = change.closedItems;
				for (const [requestId, { note, at }] of change.settled ?? []) {
					const item = snapshot.agent.items.find((i) => i.id === requestId);
					if (!item) continue;
					snapshot.assignments = snapshot.assignments?.filter(
						(a) => a.itemId !== requestId,
					);
					const id = "a" + ++snapshot.agent.n;
					const report = note
						? {
								requestId,
								resultRef: "note:" + note.id,
								resultRevision: noteRef(note).revision!,
							}
						: undefined;
					const remaining = snapshot.agent.items.filter(
						(i) => i.id !== requestId,
					);
					remaining.push({
						id,
						kind: "talk",
						value: 5,
						declines: 0,
						requested: item.requested,
						promised: true,
						text: note
							? `「${note.title}」の結果を伝える`
							: `「${item.text}」は完了できなかった`,
						reason: "未報告の調査結果",
						createdAt: at,
						noteId: note?.id ?? null,
						refs: report ? [report.resultRef, ...item.refs] : item.refs,
						...(report ? { report } : {}),
					});
					snapshot.agent.items = remaining;
				}
				if (closed?.size) {
					snapshot.agent.items = snapshot.agent.items.filter(
						(item) => !closed.has(item.id),
					);
					snapshot.assignments = snapshot.assignments?.filter(
						(item) => !closed.has(item.itemId),
					);
				}
				record.snapshot = snapshot;
				record.sourceRefs = agendaSources(snapshot);
			}
			persist(db, record);
		}
		deps.state!.saveFeedInTransaction(db, feed().cursor, feed().activeId);
	}

	function persist(db: Database, record: ReturnType<typeof agendaRecord>) {
		if (!deps.state!.saveInTransaction(db, record, now()))
			throw new Error("agency_checkpoint_stale");
		deps.state!.refreshDependenciesInTransaction(
			db,
			record.conversationId,
			record.scope,
			record.sourceRefs,
		);
	}

	async function refresh(c: AgendaScope, pass: LookPass = {}) {
		let renames = new Map<string, string>();
		const stale = deps.store.read((db) => {
			// What the agent cites of a version a consolidation replaced is the version that took its place.
			renames = new Map(
				c.agent
					.view()
					.items.flatMap((i) => i.refs)
					.filter((ref) => ref.startsWith("memory:"))
					.flatMap((ref) => {
						const now = currentRef(deps, db, ref);
						return now === ref ? [] : [[ref, now] as const];
					}),
			);
			// Replies can see live items whose status excludes them from the checkpoint.
			const sources = [
				...new Set([
					...agendaSources(agendaEnvelope(c, now())),
					...c.agent.view().items.flatMap((item) => item.refs),
				]),
			];
			return looks.stale(db, c, sources, pass);
		});
		// Saved with the new references: a restart brings the items back resting on the current version.
		if (
			renames.size !== c.renames.size ||
			[...renames].some(([from, to]) => c.renames.get(from) !== to)
		) {
			c.renames = renames;
			c.revision++;
		}
		if (!stale.length) return;
		invalidate(c);
		forgetRefs(c, stale);
		await deps.store.write((db) =>
			deps.state!.forgetInTransaction(db, {
				messageIds: [],
				itemIds: [],
				sourceRefs: stale,
			}),
		);
	}

	/**
	 * Saves the scopes that changed since their last save (and the feed). `refreshed`: the caller refreshed every scope
	 * just before, so the stale sources are not looked up again. The adoption still checks every scope (its revision and
	 * epoch), the changed or not.
	 */
	async function save(options: { refreshed?: boolean } = {}) {
		if (!deps.state || !deps.memory.referenceInputs) return false;
		if (!options.refreshed) {
			const pass: LookPass = {};
			for (const c of convs.values())
				if (convs.get(c.id) === c) await refresh(c, pass);
		}
		const captures = [...convs.values()].map((c) => ({
			c,
			revision: c.revision,
		}));
		const dirty = captures.filter(
			({ c, revision }) => persisted.get(c.id) !== revision,
		);
		const records = dirty.map(({ c }) => agendaRecord(c, hostDigest, now()));
		const capturedFeed = feed();
		const stepAdoptions = [
			...new Set(
				captures.flatMap(({ c }) =>
					c.stepAdoption && c.stepAdoption.count() > 0 ? [c.stepAdoption] : [],
				),
			),
		];
		const accepted = await deps.store.write((db) => {
			if (
				captures.some(
					({ c, revision }) =>
						convs.get(c.id) !== c ||
						c.revision !== revision ||
						c.epoch !== deps.state!.epochInTransaction(db, c.id),
				) ||
				feed().cursor !== capturedFeed.cursor ||
				feed().activeId !== capturedFeed.activeId
			)
				return false;
			if (!acceptBackgroundAdoptions(db, stepAdoptions)) return false;
			for (const record of records) persist(db, record);
			deps.state!.saveFeedInTransaction(
				db,
				capturedFeed.cursor,
				capturedFeed.activeId,
			);
			return true;
		});
		if (accepted) {
			for (const adoption of stepAdoptions) adoption.markCommitted();
			saved(
				dirty.map(({ c, revision }) => ({ id: c.id, revision })),
				capturedFeed.cursor,
			);
		}
		return accepted;
	}

	/** A purge of the user's data: the running agents forget what rests on it, then the saved records do. */
	function forgetInTransaction(
		db: Database,
		purge: Parameters<
			NonNullable<AgencyHostDeps["state"]>["forgetInTransaction"]
		>[1],
	) {
		for (const c of convs.values()) {
			const refs = new Set(
				deps.state!.forgetReferencesInTransaction(db, c.id, c.scope, purge),
			);
			const cited = new Set([
				...agendaSources(agendaEnvelope(c, now())),
				...c.agent.view().said.map((s) => baseRef(s.id)),
			]);
			if (![...refs].some((ref) => cited.has(ref))) continue;
			invalidate(c);
			forgetRefs(c, refs);
		}
		deps.state?.forgetInTransaction(db, purge);
	}

	/** Saves one scope's checkpoint in the caller's transaction (the records writer's position goes with its writes). */
	function saveScopeInTransaction(db: Database, c: AgendaScope) {
		persist(db, agendaRecord(c, hostDigest, now()));
	}

	/**
	 * The memory excluded these records (a forget on its way): what the agent holds on them, its words, its notes and
	 * its tickets go at once, as the closure delete will make them go for good. Only a scope that cites them is touched.
	 */
	function excludeRefs(c: AgendaScope, refs: readonly string[]) {
		const set = new Set(refs);
		const cited = new Set([
			...agendaSources(agendaEnvelope(c, now())),
			...c.agent.view().said.map((s) => baseRef(s.id)),
			...c.agent.view().items.flatMap((i) => i.refs.map(baseRef)),
		]);
		if (![...set].some((ref) => cited.has(ref))) return;
		invalidate(c);
		forgetRefs(c, set);
	}

	/** When the first validity end of what any scope cites comes (Infinity: none): a look is due then. */
	const nextValidityEnd = () => looks.nextValidityEnd(convs.values());

	return {
		save,
		nextValidityEnd,
		saveInTransaction,
		saveScopeInTransaction,
		refresh,
		forgetInTransaction,
		forgetRefs,
		excludeRefs,
	};
}

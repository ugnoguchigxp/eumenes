import type { Database } from "bun:sqlite";
import { z } from "zod";
import { sha256Hex } from "../../../infrastructure/digest";
import {
	changedDisplayedVersions,
	displayedReviews,
	holdReviewDisplays,
	releaseReviewVersion,
	resetMemoryReview,
	reviewCheckpoint,
	reviewHeldVersions,
	writeReviewCheckpoint,
	reviewSourcesOfMessage,
	revokedReviewVersions,
	revokeReviewStamps,
	revokeReviewVersions,
	versionKey,
	type ReviewVersion,
} from "../repository/review";
import { appendJournal, readJournal } from "./journal";

const id = z.string().min(1);
const revision = z.number().int().positive();
const version = z.strictObject({ id, revision });
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const changeSchema = z.discriminatedUnion("op", [
	z.strictObject({
		op: z.literal("hold"),
		displays: z.array(
			z.strictObject({
				representative: id,
				revision,
				peer: id,
				version: revision,
				pair_key: digest,
			}),
		),
		revoked: z.array(version),
	}),
	z.strictObject({ op: z.literal("retain"), item: version }),
	z.strictObject({ op: z.literal("revoke-source"), stamps: z.array(digest) }),
]);
const entrySchema = z.strictObject({
	seq: revision,
	previous: z.union([z.literal(""), digest]),
	change: changeSchema,
	head: digest,
});
type Change = z.infer<typeof changeSchema>;
type Entry = z.infer<typeof entrySchema>;
const hashOf = ({ seq, previous, change }: Omit<Entry, "head">) =>
	sha256Hex(JSON.stringify([seq, previous, change]));
const empty = { seq: 0, head: "" };

export function reviewJournalPathOf(forgetJournal: string) {
	return `${forgetJournal}.review.jsonl`;
}

function apply(db: Database, { change, seq, head }: Entry) {
	switch (change.op) {
		case "hold":
			holdReviewDisplays(db, change.displays);
			revokeReviewVersions(db, change.revoked);
			break;
		case "retain":
			releaseReviewVersion(db, change.item.id, change.item.revision);
			break;
		case "revoke-source":
			revokeReviewStamps(db, change.stamps);
			break;
	}
	writeReviewCheckpoint(db, seq, head);
}

/** The file can be ahead of SQLite after a crash or restore. Every read uses the reconciled checkpoint. */
export function createReviewProtection(path: string, onWrite: () => void) {
	let current: typeof empty | null = null;
	function ready(db: Database) {
		const applied = reviewCheckpoint(db) ?? empty;
		return (
			current !== null &&
			current.head === applied.head &&
			current.seq === applied.seq
		);
	}
	function append(db: Database, change: Change) {
		if (!ready(db)) throw new Error("memory_review_journal_unavailable");
		const body = { seq: current!.seq + 1, previous: current!.head, change };
		const entry = { ...body, head: hashOf(body) };
		try {
			appendJournal(path, entry);
			current = entry;
			apply(db, entry);
		} catch (error) {
			current = null;
			throw error;
		} finally {
			onWrite();
		}
	}
	return {
		ready,
		generation: (db: Database) => reviewCheckpoint(db)?.head ?? "",
		reconcile(db: Database) {
			current = null;
			let previous = empty;
			const entries = readJournal<unknown>(path).map((raw) => {
				const entry = entrySchema.parse(raw);
				if (
					entry.seq !== previous.seq + 1 ||
					entry.previous !== previous.head ||
					entry.head !== hashOf(entry)
				)
					throw new Error("memory_review_journal_chain");
				previous = entry;
				return entry;
			});
			const applied = reviewCheckpoint(db) ?? empty;
			const matching = applied.seq === 0 ? empty : entries[applied.seq - 1];
			if (!matching || matching.head !== applied.head)
				throw new Error("memory_review_journal_checkpoint");
			for (const entry of entries.slice(applied.seq)) apply(db, entry);
			current = previous;
			return applied.seq < entries.length;
		},
		hidden(db: Database) {
			return new Set(
				[...reviewHeldVersions(db), ...revokedReviewVersions(db)].map(
					versionKey,
				),
			);
		},
		holds: reviewHeldVersions,
		beforeForget(db: Database, ids: readonly string[]) {
			const displays = displayedReviews(db, ids);
			if (displays.length) append(db, { op: "hold", displays, revoked: [] });
		},
		afterStateChange(db: Database) {
			const revoked = changedDisplayedVersions(db);
			if (!revoked.length) return;
			const versions = new Set(revoked.map(versionKey));
			const displays = displayedReviews(
				db,
				revoked.map(({ id }) => id),
			).filter((d) =>
				versions.has(
					versionKey({ id: d.representative, revision: d.revision }),
				),
			);
			append(db, { op: "hold", displays, revoked });
		},
		suppress(db: Database, id: string, revision: number) {
			const displays = displayedReviews(db, [id]).filter(
				(d) => d.revision === revision,
			);
			if (displays.length) append(db, { op: "hold", displays, revoked: [] });
		},
		retain(db: Database, item: ReviewVersion) {
			append(db, { op: "retain", item });
		},
		revokeSource(db: Database, messageId: string) {
			const stamps = reviewSourcesOfMessage(db, messageId);
			if (stamps.length) append(db, { op: "revoke-source", stamps });
		},
		reset: resetMemoryReview,
	};
}

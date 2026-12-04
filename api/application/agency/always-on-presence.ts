import type { AgendaItem, AgendaTicket } from "eumenes-agency/agenda";
import { RETURN_LINES } from "eumenes-agency/agenda";
import { toErrorCode } from "../../infrastructure/error-code";
import { getLogger } from "../../infrastructure/logger";
import type { AgendaAwayMaterial } from "../../domains/dialogue";
import type { AgendaScope } from "./always-on-scope";
import { think } from "./always-on-thoughts";
import type { AgencyHostDeps } from "./host-types";

const log = getLogger("agency");

/** A sign after this long without one is the user coming back (spec proactive-agent-attention-2026-12-04 §4.2). */
export const RETURN_GAP_MS = 30 * 60_000;
/** How stale the kept last sign may grow between writes: a restart measures a return from it. */
const KEEP_EVERY_MS = 60_000;

/** Where a sign of the user came from: a press or keystroke on a screen, a recording for recognition, their words. */
export type SignSource = "screen" | "voice" | "words";

type SpeakTicket = Extract<AgendaTicket, { kind: "speak" }>;

/**
 * The user's presence for the always-on host: the newest of their signs, kept across a restart, and the welcome back
 * when one comes after RETURN_GAP_MS. Only the agent of the conversation in charge (`activeId`) gathers what it told
 * the conversation meanwhile into one line; a start of the server is no return. Signs decide nothing else.
 */
export function createAgendaPresence(ctx: {
	deps: AgencyHostDeps;
	now(): number;
	/** The scope of the conversation in charge, while the host serves it. */
	active(): AgendaScope | undefined;
	/** The reading position the host's checkpoints stand at (null: none yet), for a feed row not written yet. */
	feed(): { cursor: number; activeId: string | null } | null;
	kick(c: AgendaScope): void;
	track<T>(p: Promise<T>): Promise<T>;
}) {
	let last: number | null = null;
	let kept: number | null = null;
	const keep = (at: number) => {
		const state = ctx.deps.state;
		if (!state) return;
		kept = at;
		void ctx.track(
			ctx.deps.store
				.write((db) => state.saveLastSignInTransaction(db, at, ctx.feed()))
				.catch((error) =>
					log.warn("agency.presence_save_failed", {
						reason: toErrorCode(error, "presence_save_failed"),
					}),
				),
		);
	};

	/** The welcome back: the agent gathers what it told meanwhile (the reply tells it when the user's words came). */
	function welcome(
		c: AgendaScope,
		at: number,
		gapMs: number,
		from: SignSource,
	) {
		const materials = c.awayMaterials;
		c.awayMaterials = [];
		c.revision++;
		const minutes = Math.round(gapMs / 60_000);
		let gathered = 0;
		if (from !== "words") {
			const lines = ctx.deps.store.read((db) =>
				materials.flatMap((m) => {
					const source = ctx.deps.conversation.sourceInTransaction(
						db,
						m.messageId,
					);
					return source.state === "available"
						? [{ text: source.message.text, refs: [m.messageId, ...m.refs] }]
						: [];
				}),
			);
			gathered =
				c.agent.returned({ at, awayMs: gapMs, lines })?.away?.lines.length ?? 0;
		}
		think(
			c,
			at,
			"return",
			`戻り: ${minutes}分ぶり（${
				from === "words"
					? "返事で伝える"
					: gathered
						? `まとめ ${gathered}件`
						: "まとめなし"
			}）`,
		);
		log.info("agency.returned", {
			subjectId: c.id,
			gapMs,
			// How many lines the welcome back gathers (0: none, or the reply tells them).
			count: gathered,
		});
		if (gathered) ctx.kick(c);
	}

	return {
		/** The kept last sign; a start of the server goes on from it (it is no return). */
		load() {
			last = kept =
				ctx.deps.store.read((db) =>
					ctx.deps.state?.lastSignInTransaction(db),
				) ?? null;
		},
		/** One sign of the user at `at`. Never throws: it is told from the screen and voice paths. */
		/** The newest sign (null: none yet). */
		last: () => last,
		sign(at: number, from: SignSource) {
			try {
				if (!Number.isFinite(at) || (last !== null && at <= last)) return;
				const gap = last === null ? 0 : at - last;
				const returned = last !== null && gap >= RETURN_GAP_MS;
				last = at;
				const c = ctx.active();
				if (returned && c) welcome(c, at, gap, from);
				else if (c?.awayMaterials.length) {
					// The user is here: what was told before this sign is in front of them.
					c.awayMaterials = [];
					c.revision++;
				}
				if (returned || kept === null || at - kept >= KEEP_EVERY_MS) keep(at);
			} catch (error) {
				log.warn("agency.presence_failed", {
					reason: toErrorCode(error, "presence_failed"),
				});
			}
		},
	};
}

/**
 * A line the agent wrote into the conversation in charge: what it promised (a report, an assignee's question) is kept
 * for the welcome back until the user's next sign, the newest RETURN_LINES of them.
 */
export function holdAwayMaterial(
	c: AgendaScope,
	ticket: SpeakTicket,
	messageId: string,
	written: { at: number; lastSign: number | null },
) {
	// A sign that came while the line was being written saw it: it is no line told while the user was away.
	if (written.lastSign !== null && written.lastSign >= written.at) return;
	const items = c.agent.view().items;
	const item = items.find((i) => i.id === ticket.itemId);
	if (!item?.promised || item.away) return;
	const material: AgendaAwayMaterial = {
		messageId,
		refs: [...ticket.refs],
		kind: asksForAssignee(items, item) ? "question" : "report",
	};
	c.awayMaterials = [material, ...c.awayMaterials].slice(0, RETURN_LINES);
	c.revision++;
}

/** The line asks the user what an assignee wants to know. */
const asksForAssignee = (items: readonly AgendaItem[], line: AgendaItem) =>
	items.some(
		(i) =>
			i.delegatedTo !== undefined &&
			typeof i.question === "string" &&
			i.question !== "" &&
			line.text.includes(i.question),
	);

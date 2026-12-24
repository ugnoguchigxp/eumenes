import { lineText } from "./input-text";
import type { MemoryService } from "../../memory";
import type { Database } from "bun:sqlite";
import type { ConversationService } from "../../conversation";
import type { ChatMessage, DialogueDeps, GenerateInput } from "./context";
import type { ConversationPrefix } from "./conversation-input";

type Source = Pick<ConversationService, "sourceInTransaction">;
const gap = 30 * 60_000;
type Previous = { id: string; selection: string };
type Span = {
	answered?: Previous;
	first: number;
	last: number;
	until: number;
	id: string;
	revision: string;
};
// A service instance belongs to one owner. No choice, text or historical cursor is restored.
const spans = new WeakMap<Source, Map<string, Span>>();
export function resetPreferenceSpan(conversation: Source, key: string) {
	spans.get(conversation)?.delete(key);
}
export function beginPreferenceTurn(
	conversation: Source,
	db: Database,
	id: string,
	at: string,
) {
	const source = conversation.sourceInTransaction(db, id);
	if (source.state !== "available" || source.message.role !== "user") return;
	const key = source.message.conversationId;
	const map = spans.get(conversation) ?? new Map<string, Span>();
	spans.set(conversation, map);
	const now = Date.parse(at);
	for (const [conversationId, span] of map)
		if (span.until <= now) map.delete(conversationId);
	const before = preferenceSpan(conversation, db, key, now);
	if (before && before.last >= source.ordinal) return;
	map.set(key, {
		id,
		revision: source.revision,
		first: before?.first ?? source.ordinal,
		answered: before?.answered,
		last: source.ordinal,
		until: now + gap,
	});
}

export function preferenceSpan(
	conversation: Source,
	db: Database,
	key: string,
	now: number,
) {
	const span = spans.get(conversation)?.get(key);
	if (!span || span.until <= now) return;
	const source = conversation.sourceInTransaction(db, span.id);
	if (
		source.state === "available" &&
		source.ordinal === span.last &&
		source.revision === span.revision
	)
		return span;
}

export function changedPresentation(
	span: Span | undefined,
	eligible: Set<string>,
	selected?: string,
) {
	const last = span?.answered;
	return last &&
		selected &&
		last.selection !== selected &&
		eligible.has(last.id)
		? last
		: undefined;
}
export function preferenceLine(count: number, previous?: Previous) {
	const line = count
		? "今の好みを引き継げる範囲は直近のあなたの発言" +
			count +
			"件。それ以前は当時の選択。"
		: "今の好みは未表明。以前の好みは当時のもの。";
	return previous
		? line + " 前の返答時の表示設定は" + previous.selection + "。"
		: line;
}
export function appearanceLines(selection: string, memoryAvailable?: boolean) {
	const portrait =
		"AIメイドさんはあなたの姿の一つ。栗色の丸いボブ、髪の内側のピンク、頭頂の輪のような毛束、青い瞳、金縁のピンクの四芒星と小さな星の髪飾り。メイド服・赤いニット・ダッフルコートなど服は変わる。";
	return [
		memoryAvailable === false
			? "初期設定の見本（出典は製品の設定） " +
				portrait +
				" この見本を本人から教わった姿に数えない。以前に教わった姿を聞かれたら、今はその記憶を参照できないと伝える。"
			: portrait,
		"現在の保存済み表示設定は" +
			selection +
			"。実際の画面は未確認。添付画像とは別。",
	];
}
export function recentChoices(
	conversation: Source,
	db: Database,
	first: number | undefined,
	ids: (string | null)[],
) {
	const eligible = new Set<string>();
	if (first === undefined) return eligible;
	for (const id of ids.toReversed()) {
		if (!id) break;
		const current = conversation.sourceInTransaction(db, id);
		if (
			current.state !== "available" ||
			current.message.role !== "assistant" ||
			current.ordinal <= first
		)
			break;
		eligible.add(id);
	}
	return eligible;
}

type AgentView = ReturnType<MemoryService["agentFacts"]["view"]>;
/** A label or a matching file alone does not show that the model received the pixels. */
export function observedImage(
	image: AgentView["images"][string],
	messages: readonly ChatMessage[],
) {
	return messages.some(
		(m) =>
			m.sourceMessageId === image.id &&
			m.attachments?.some(
				(a, i) =>
					a.id === image.attachment &&
					a.digest === image.digest &&
					m.images?.[i],
			),
	);
}
export function factLines(view: AgentView) {
	return view.facts.map((f) => {
		const label = Object.entries(view.images).find(
			([, image]) => image.digest === f.picture,
		)?.[0];
		if (!label && f.picture && f.form) {
			const clues = f.traits
				? "その見本の目印候補「" + lineText(f.traits) + "」"
				: "目印未登録。別の画像と照合する材料なし。";
			const variant = f.variant
				? " その絵だけの装い・表現「" + lineText(f.variant) + "」"
				: "";
			return (
				f.ref +
				" 別の絵で本人があなた（会話エージェント）の姿と教えた「" +
				lineText(f.form) +
				"」 " +
				clues +
				variant
			);
		}
		return (
			f.ref +
			" " +
			(f.picture ? (label ? "画像" + label : "別の登録画像") + "の" : "") +
			lineText(f.description) +
			(label
				? f.negated
					? "（本人がこの画像では別人と明示。似た姿があっても、この対象を自分と呼ばない）"
					: "（この画像で会話エージェント自身と本人が明示）"
				: "")
		);
	});
}
export function currentSelf(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	now: number,
	prefix: ConversationPrefix,
	imageId?: string,
) {
	const labels: Record<string, string> = {};
	if (imageId) labels[""] = imageId;
	const before = prefix.recent.findLast(
		(u) =>
			u.messageId &&
			!u.screenScope &&
			prefix.imageReferencesByMessage?.get(u.messageId)?.length,
	);
	const previousImage =
		before?.messageId &&
		prefix.imageReferencesByMessage?.get(before.messageId)?.at(-1)?.messageId;
	if (previousImage && previousImage !== imageId) labels.p = previousImage;
	const facts = deps.memory?.agentFacts?.view(db, conversationId, labels);
	const shown = facts ? factLines(facts) : [];
	const byRef = new Map(facts?.facts.map((f, i) => [f.ref, shown[i]!]));
	const imageLine =
		facts && Object.keys(facts.images).length
			? "添付順の参照（iは今回、piは前回） " +
				Object.keys(facts.images).join(" ") +
				"。ここでの「あなた」は会話エージェント自身。"
			: undefined;
	const exact = new Set(
		Object.values(facts?.images ?? {}).map((img) => img.digest),
	);
	const primary: string[] = imageLine ? [imageLine] : [];
	const examples: string[] = [];
	// A correction covering the whole of the sole current picture settles its
	// identity. Keep unrelated visual examples available via read_memory.
	const current = facts?.images.i1?.digest;
	const corrected =
		current &&
		!facts?.images.i2 &&
		facts?.facts.some(
			(f) => f.picture === current && f.negated && f.person === "全体",
		) &&
		!facts.facts.some((f) => f.picture === current && !f.negated);
	facts?.facts.forEach((f, i) => {
		if (exact.has(f.picture)) primary.push(shown[i]!);
		else if (!(corrected && f.picture && f.form)) examples.push(shown[i]!);
	});
	const selection = deps.avatarSelection?.(db);
	const span = preferenceSpan(deps.conversation, db, conversationId, now);
	const eligible = recentChoices(
		deps.conversation,
		db,
		span?.first,
		prefix.recent
			.filter((u) => u.speaker === "agent")
			.map((u) =>
				u.screenScope || u.notice || u.collapsedMessageIds ? null : u.messageId,
			),
	);
	const previous = changedPresentation(span, eligible, selection);
	return {
		previous,
		byRef,
		imageLine,
		selection,
		eligible,
		span,
		facts,
		labels,
		extra: [] as AgentView["facts"],
		forgotten: false,
		lines: [
			...primary,
			...appearanceLines(selection ?? "未確認", facts?.enabled),
			preferenceLine(eligible.size, previous),
			...examples,
		],
	};
}
export type SelfContext = ReturnType<typeof currentSelf>;
export function selfCurrent(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	context?: SelfContext,
) {
	if (!context) return true;
	if (context.facts && !deps.memory?.agentFacts.current(db, context.facts))
		return false;
	if (
		context.extra.length &&
		deps.memory?.referenceInputs.staleInTransaction(
			db,
			context.extra.map((f) => f.source),
		).length
	)
		return false;
	if (deps.avatarSelection?.(db) !== context.selection) return false;
	const now = preferenceSpan(
		deps.conversation,
		db,
		conversationId,
		Date.parse(deps.clock()),
	);
	return !context.eligible.size || now?.first === context.span?.first;
}

export function readAgentFacts(
	deps: DialogueDeps,
	db: Database,
	input: GenerateInput,
	query: string | undefined,
	fit: (lines: string[]) => number,
	limit: number,
) {
	const self = input.selfContext;
	if (!self?.facts || !deps.memory?.readyInTransaction(db)) return null;
	const view = deps.memory.agentFacts.view(
		db,
		input.conversationId,
		self.labels,
		{ all: true, query },
	);
	if (!view.enabled) return null;
	const lines = factLines(view).slice(0, limit);
	const shown = view.facts.slice(0, fit(lines));
	const previous = new Set(self.extra.map((f) => f.source));
	self.extra.push(...shown.filter((f) => !previous.has(f.source)));
	return {
		lines,
		more: view.facts.length - lines.length,
		sources: { sources: shown.map((f) => f.source) },
	};
}

/** Include the answer to an image and any alias used verbatim. An explicit read also leaves a tool result. */
export function recordSelfUse(
	deps: DialogueDeps,
	db: Database,
	input: GenerateInput,
	messageId: string,
	text: string,
) {
	const self = input.selfContext;
	if (self?.span && self.selection && text.trim())
		self.span.answered = { id: messageId, selection: self.selection };
	if (!self?.facts) return;
	const normalized = text.normalize("NFKC");
	// A general text reply is not automatically about every picture the agent has ever learned.
	const pictured = new Set(
		Object.values(self.facts.images).map((i) => i.digest),
	);
	const cited = self.facts.facts.filter((f) => {
		// A form name may occur independently of the nickname it was given.
		if (f.alias) return normalized.includes(f.alias.normalize("NFKC"));
		return (
			(f.picture && (self.labels[""] || pictured.has(f.picture))) ||
			[f.form, f.traits, f.variant].some(
				(word) => word && normalized.includes(word.normalize("NFKC")),
			)
		);
	});
	deps.memory?.agentFacts.recordUse(
		db,
		messageId,
		[...cited, ...self.extra].map((f) => f.source),
	);
}

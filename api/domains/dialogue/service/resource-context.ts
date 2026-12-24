import type { Database } from "bun:sqlite";
import { parseResourceUri } from "../../resources";
import type { Run, ScreenObservation } from "../contracts";
import type { ScreenReport } from "../../tool-runtime";
import { liveSession } from "../repository";
import { runViewingResource } from "../repository/resources";
import type { DialogueDeps } from "./context";
import { lineText } from "./input-text";
import { replaceResourceUris } from "./resource-text";
import { viewedSpecialistTarget } from "./specialist-context";
import { currentRunScreen, submittedScreen } from "./run-screen";

/** The displayed text and the ledger reference the host actually placed on this line. */
export type ResourceContextLine = { text: string; resource?: string };

/** Historical replies can name the document; the host supplies an actionable link when it is shown again. */
export function documentReferencesInText(
	deps: Pick<DialogueDeps, "resources" | "resourceLedger">,
	db: Database,
	conversationId: string,
	text: string,
): string {
	return replaceResourceUris(text, (uri) => {
		if (!uri.startsWith("eumenes://markdown.document/")) return uri;
		const row = deps.resourceLedger?.byUriInTransaction(
			db,
			conversationId,
			uri,
		);
		const resolved =
			row && !row.forgottenAt
				? deps.resources?.registry.resolveInTransaction(db, uri)
				: undefined;
		return resolved?.ok
			? `文書「${lineText(resolved.resource.label)}」`
			: "文書の参照";
	});
}

const phases = {
	loading: "読込中",
	ready: "表示可能",
	blocked: "表示できない",
	error: "画面エラー",
} as const;
const selections = {
	none: "対象未選択",
	selected: "対象選択済み",
	loading: "選択対象を読込中",
	error: "選択対象の読込に失敗",
} as const;
const activities = {
	pending: "処理待ち",
	running: "処理中",
	completed: "処理完了",
	failed: "処理失敗",
	cancelled: "処理取消済み",
} as const;

/**
 * What the adapters of a screen are told of it: its phase and content revision, the selected element (an identifier
 * the adapter checks against its own state, §4.7), the conversation, and the work of the conversation's live session
 * on that screen (null: the screen shows no session's work).
 */
function screenReport(
	db: Database,
	conversationId: string,
	observed: ScreenObservation,
): ScreenReport {
	const live = liveSession(db, conversationId);
	return {
		phase: observed.phase,
		...(observed.contentRevision !== undefined
			? { contentRevision: observed.contentRevision }
			: {}),
		...(observed.focus ? { focus: observed.focus } : {}),
		...(observed.viewport ? { viewport: observed.viewport } : {}),
		conversationId,
		workRef:
			live &&
			live.state !== "closing" &&
			live.artifactRevisionId === observed.artifactRevisionId
				? live.workRef
				: null,
	};
}

/**
 * What the screen the user sent from tells of itself, from its own domain's saved state (`- 画面で選択中の部品: …`): the
 * specialist reads these with the utterance (§4.7). Empty when the run carries no ready screen.
 */
export function sentScreenFactsInTransaction(
	deps: DialogueDeps,
	db: Database,
	run: Run,
): string[] {
	const sent = submittedScreen(deps, db, run.id);
	if (!sent || sent.phase !== "ready") return [];
	const registered = deps.toolchains?.screenInTransaction?.(
		db,
		sent.artifactRevisionId,
		screenReport(db, run.conversationId, sent),
	);
	return (registered?.facts ?? []).flatMap((block) => {
		const [head, ...rest] = block.map(lineText);
		return head ? [`- ${head}`, ...rest.map((line) => `  ${line}`)] : [];
	});
}

/** A bounded projection of the run's own screen, shared by routing and normal talk. */
export function screenLinesInTransaction(
	deps: DialogueDeps,
	db: Database,
	run: Run,
): ResourceContextLine[] {
	const sent = submittedScreen(deps, db, run.id);
	const live = currentRunScreen(deps, db, run);
	const useLive = sent === undefined || run.sourceKind === "notice";
	const observed = useLive ? live : sent;
	const registered =
		observed &&
		deps.toolchains?.screenInTransaction?.(
			db,
			observed.artifactRevisionId,
			screenReport(db, run.conversationId, observed),
		);
	const screen = registered?.conversationScreen && !live ? undefined : observed;
	const lines: ResourceContextLine[] = [];
	const variant =
		registered && (screen?.variantId ?? registered.defaultVariant);
	const adapterRefs =
		variant && registered?.variants.includes(variant)
			? registered.adapterRefs
			: undefined;
	if (screen && registered && variant && adapterRefs) {
		const details = [
			phases[screen.phase],
			screen.selection && selections[screen.selection],
			screen.activity && activities[screen.activity],
			screen.dirty && "未保存変更あり",
			screen.contentRevision !== undefined &&
				`内容版 ${screen.contentRevision}`,
		]
			.filter(Boolean)
			.join("、");
		lines.push({
			text: `- ${useLive ? "今の画面" : "送信時の画面"}「${lineText(registered.title)}」（表示モード「${lineText(variant)}」、${details}、観測 ${screen.observedAt}）`,
		});
		if (registered.description)
			lines.push({
				text: `- 登録概要（参考資料）「${lineText(registered.description)}」`,
			});
		// What the screen's own domain tells of it from its saved state: one item, its further lines indented. Given
		// for what the user looked at when sending only; a notice or the agent's own turn carries its own facts.
		for (const block of useLive ? [] : (registered.facts ?? [])) {
			const [head, ...rest] = block.map(lineText);
			if (head)
				lines.push({
					text: [`- ${head}`, ...rest.map((line) => `  ${line}`)].join("\n"),
				});
		}
	}
	const viewing = screen
		? adapterRefs
			? viewingLineInTransaction(deps, db, run, adapterRefs)
			: undefined
		: viewingLineInTransaction(deps, db, run);
	if (viewing)
		lines.push({
			text: `- ${lineText(viewing.text)}（${screen ? "送信時に画面に表示" : "画面に表示中"}）`,
			resource: viewing.resource,
		});
	const target = viewedSpecialistTarget(deps, db, run);
	if (target)
		lines.push({
			text: `- ${lineText(target.specialist)}「${lineText(target.label)}」（画面に表示中、target ${target.ref}）`,
		});
	return lines;
}

/**
 * The resource the run's screen showed, as `## State`'s line of what is in front of the user (`a3 画像「…」`). The Web sends the resource's
 * URI; it is entered into the ledger as `viewed` (the same URI keeps its number) and the model reads only the
 * number. Anything else the run carries, or a resource its owner no longer has, adds no line.
 */
function viewingLineInTransaction(
	deps: Pick<DialogueDeps, "resources" | "resourceLedger" | "openings">,
	db: Database,
	run: { id: string; conversationId: string },
	adapterRefs?: readonly string[],
) {
	const access = deps.resources;
	const ledger = deps.resourceLedger;
	if (!access || !ledger) return undefined;
	const opening = deps.openings?.get(run.id);
	const viewing =
		opening && !opening.admitting ? opening.sent.viewing : undefined;
	const stored =
		viewing && "resource" in viewing
			? viewing.resource
			: runViewingResource(db, run.id);
	const parsed = stored ? parseResourceUri(stored) : null;
	if (!parsed) return undefined;
	const resolved = access.registry.resolveInTransaction(db, parsed.uri);
	if (!resolved.ok) return undefined;
	if (adapterRefs && !adapterRefs.includes(resolved.resource.adapterRef))
		return undefined;
	const entered = ledger.enterInTransaction(db, {
		conversationId: run.conversationId,
		uri: parsed.uri,
		kind: resolved.resource.kind,
		label: resolved.resource.label,
		source: "viewed",
	});
	if (entered.forgottenAt) return undefined;
	const resource = `a${entered.ref}`;
	return {
		resource,
		text: `${resource} ${resolved.resource.kindLabel}「${lineText(resolved.resource.label)}」`,
	};
}

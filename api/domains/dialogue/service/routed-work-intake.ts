import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import { systemContext } from "../../../infrastructure/system-context";
import { byId } from "../repository";
import {
	cancelWorkIntake,
	finishWorkIntake,
	invalidateWorkArgumentMemory,
	workIntake,
	type AssignmentPlan,
	type WorkIntake,
} from "../repository/work-intake";
import {
	artifactLaunchers,
	resolveArtifactOpen,
	type ArtifactRequest,
} from "./artifact-open";
import { TOOL_NAMES } from "./generation-tools";
import { generationStale } from "./generation-stream";
import { DEVELOPMENT_ROLE } from "./executor-search";
import { lineText, nameKey } from "./input-text";
import { handWith } from "./routed-actions";
import type { ChoiceCandidate } from "./routed-choice";
import { fieldsOf } from "./routed-fields";
import type { Turn } from "./routed-turn";
import { argumentMemoryCurrent } from "./argument-memory";
import { StaleAnswerInput } from "../../inference";
import {
	currentWorkSources,
	featureEvidenceInTransaction,
	prepareWorkIntake,
	previousInstantInputsInTransaction,
} from "./work-intent";

const log = getLogger("dialogue");
const WEB_RESEARCH = "web.note";
const UNAVAILABLE =
	"担当を検索しましたが、この依頼を引き受けられる状態ではありませんでした。";
const NO_FEATURE =
	"登録済みの機能を検索しましたが、依頼に合う機能を特定できませんでした。";

/** Resolve the model's interpretation of the name through the active registry. */
function namedToolchain(turn: Turn, text: string | undefined) {
	if (!text) return;
	const { deps } = turn;
	return deps.store.read((db) => {
		const name = nameKey(text);
		const matches = deps
			.toolchains!.catalogInTransaction(db)
			.filter((entry) => {
				if (entry.selectable === false) return false;
				if (nameKey(entry.id) === name) return true;
				try {
					const { toolchain } = deps.toolchains!.resolveInTransaction(
						db,
						entry.revisionId,
					);
					return [
						toolchain.title,
						toolchain.functionName,
						...toolchain.aliases,
					].some((alias) => alias !== undefined && nameKey(alias) === name);
				} catch {
					return false;
				}
			});
		return matches.length === 1 ? matches[0]!.id : undefined;
	});
}

async function finish(
	turn: Turn,
	result: Parameters<typeof finishWorkIntake>[2],
) {
	const { deps, input, signal } = turn;
	await deps.store.write((db) => {
		signal.throwIfAborted();
		if (!argumentMemoryCurrent(db, deps.memory, input.argumentMemory))
			throw new StaleAnswerInput();
		if (
			byId(db, input.runId)?.status !== "running" ||
			generationStale(deps, db, input)
		)
			throw new Error("run_changed");
		if (!finishWorkIntake(db, input.runId, result, input.argumentMemory))
			throw new Error("work_intake_changed");
	});
	turn.answer(result.say);
}

const titles = (candidate: ChoiceCandidate) =>
	lineText(candidate.title).slice(0, 80);

type FeatureCandidate = ChoiceCandidate & { role?: string };
type AssignedIntake = WorkIntake<AssignmentPlan> & { plan: AssignmentPlan };

function exactFeature(query: string, candidates: readonly FeatureCandidate[]) {
	const key = nameKey(query);
	const exact = candidates.filter(({ id, title }) =>
		[id, title].some((name) => nameKey(name) === key),
	);
	return exact.length === 1 ? exact[0] : undefined;
}

/** Search finds the live cards. The model matches the requested operation against their registered descriptions. */
async function selectFeature(
	turn: Turn,
	intake: AssignedIntake,
	candidates: readonly FeatureCandidate[],
	named: string | undefined,
) {
	const { plan } = intake;
	const { deps, input } = turn;
	const available = candidates.filter(
		({ id, role, execution }) =>
			id !== WEB_RESEARCH &&
			role !== DEVELOPMENT_ROLE &&
			execution !== "read" &&
			execution !== "session",
	);
	const exact = exactFeature(named ?? plan.query ?? "", available);
	if (named || exact || !available.length) return exact;
	const evidence = deps.store.read((db) =>
		featureEvidenceInTransaction(
			deps,
			db,
			input.conversationId,
			intake.sources,
		),
	);
	if (evidence.length !== intake.sources.length) return;
	const selected = await turn.choose(
		[
			{
				role: "system",
				content: systemContext("dialogue.contexts.local.feature-selection", {}),
			},
			{
				role: "user",
				content: JSON.stringify({
					request: plan.request,
					query: plan.query,
					lookupOnly: !!plan.lookupOnly,
					evidence,
					candidates: available.map(
						({ id, title, summary, execution, useWhen, avoidWhen }) => ({
							id,
							title,
							summary,
							execution,
							useWhen,
							...(avoidWhen?.length ? { avoidWhen } : {}),
						}),
					),
				}),
			},
		],
		{
			type: "object",
			properties: {
				choice: {
					type: "string",
					enum: ["none", ...available.map(({ id }) => id)],
				},
			},
			required: ["choice"],
			additionalProperties: false,
		},
		undefined,
		"feature_selection",
	);
	return selected && selected !== "cut"
		? available.find(({ id }) => id === selected.choice)
		: undefined;
}

async function releaseToTalk(turn: Turn): Promise<"talk"> {
	const { deps, input, signal } = turn;
	await deps.store.write((db) => {
		signal.throwIfAborted();
		if (
			byId(db, input.runId)?.status !== "running" ||
			generationStale(deps, db, input)
		)
			throw new Error("run_changed");
		cancelWorkIntake(db, input.runId);
	});
	return "talk";
}

type CandidateDelivery =
	| { status: "done" }
	| { status: "retry" }
	| { status: "unfilled"; candidate: FeatureCandidate };

async function deliverCandidate(
	turn: Turn,
	intake: AssignedIntake,
	candidate: FeatureCandidate,
	feature: boolean,
): Promise<CandidateDelivery> {
	const { deps, input } = turn;
	const { plan } = intake;
	const argumentCard = candidate.commandInputs
		? { ...candidate, inputs: candidate.commandInputs }
		: candidate;
	const evidence = feature
		? deps.store.read((db) => {
				const refs = intake.sources.filter(
					({ id }) => id !== input.inputMessageId,
				);
				return {
					referencedHistory: featureEvidenceInTransaction(
						deps,
						db,
						input.conversationId,
						refs,
					),
					previousInputs:
						candidate.execution === "instant"
							? previousInstantInputsInTransaction(
									deps,
									db,
									input.conversationId,
									refs,
									candidate.id,
								)
							: undefined,
				};
			})
		: {};
	const filled = await fieldsOf(
		turn,
		plan.request,
		argumentCard,
		plan.request,
		!!plan.diagnosticRef,
		{
			originalRequest: turn.utterance,
			questionMode: "save",
			...evidence,
		},
	);
	if ("step" in filled) {
		if (!filled.question) return { status: "unfilled", candidate };
		await finish(turn, { state: "waiting", say: filled.question });
		return { status: "done" };
	}
	if (candidate.execution === "instant") {
		const result = await turn.act(TOOL_NAMES.delegate, {
			toolchain: candidate.id,
			inputs: filled.fields.inputs ?? {},
		});
		const answer =
			"outcome" in result
				? (result.outcome.result as {
						answered?: boolean;
						answer?: string;
						needsInput?: boolean;
						code?: string;
						issues?: Array<{ path?: string; reason?: string }>;
					})
				: undefined;
		const issueNote =
			!answer?.answered && Array.isArray(answer?.issues) && answer.issues.length
				? `（${answer.issues
						.slice(0, 3)
						.map((i) => `${i.path ?? "inputs"}: ${i.reason ?? "invalid"}`)
						.join("、")}）`
				: "";
		await finish(
			turn,
			answer?.answered && answer.answer
				? {
						state: answer.needsInput ? "waiting" : "accepted",
						say: answer.answer,
					}
				: {
						state: "failed",
						say: `「${titles(candidate)}」の実行結果を取得できませんでした。${issueNote}`,
					},
		);
		return { status: "done" };
	}
	const result = await handWith(
		turn,
		candidate,
		{
			...filled.fields,
			...(plan.refs ? { refs: plan.refs } : {}),
			...(plan.diagnosticRef ? { diagnosticRef: plan.diagnosticRef } : {}),
		},
		plan.request,
	);
	if (typeof result === "object" && "assigned" in result) {
		const receipt = deps.store.read((db) => workIntake(db, input.runId));
		if (receipt?.state !== "accepted" || !receipt.say)
			throw new Error("work_intake_receipt_missing");
		turn.answer(receipt.say);
		return { status: "done" };
	}
	if (typeof result === "object" && result.question) {
		await finish(turn, { state: "waiting", say: result.question });
		return { status: "done" };
	}
	const code = typeof result === "object" ? result.code : undefined;
	if (code === "toolchain_revision_changed" || code === "toolchain_unavailable")
		return { status: "retry" };
	log.warn("dialogue.work_intake_refused", {
		reason: code ?? "not_delegated",
	});
	await finish(turn, {
		state: "failed",
		say:
			code === "work_intake_source_changed"
				? "元の依頼か条件が更新されたため、着手していません。"
				: `${titles(candidate)}がこの依頼を受け付けられませんでした。`,
	});
	return { status: "done" };
}

/** Re-evaluate an unassigned development request as a general feature before failing back to talk. */
async function fallbackToFeature(
	turn: Turn,
	intake: AssignedIntake,
): Promise<"done" | "talk"> {
	const { plan } = intake;
	const fallbackIntake: AssignedIntake = {
		...intake,
		plan: { ...plan, kind: "feature", query: plan.request },
	};
	for (let attempt = 0; attempt < 2; attempt++) {
		const searched = await turn.act(
			TOOL_NAMES.search,
			{ query: plan.request.slice(0, 2000) },
			undefined,
			null,
		);
		const candidates =
			"outcome" in searched
				? (searched.outcome.result as { candidates?: FeatureCandidate[] })
						.candidates
				: null;
		const matched = await selectFeature(
			turn,
			fallbackIntake,
			candidates ?? [],
			undefined,
		);
		if (!matched) return releaseToTalk(turn);
		const delivered = await deliverCandidate(
			turn,
			fallbackIntake,
			matched,
			true,
		);
		if (delivered.status === "done") return "done";
		if (delivered.status === "unfilled") return releaseToTalk(turn);
	}
	return releaseToTalk(turn);
}

/** Deliver the saved decision. Neither selection nor delivery depends on the prose reply. */
async function deliver(
	turn: Turn,
	intake: AssignedIntake,
): Promise<"done" | "talk"> {
	const { deps } = turn;
	const { plan } = intake;
	const feature = plan.kind === "feature";
	const named = namedToolchain(turn, feature ? plan.query : plan.assignee);
	const assignee =
		feature || plan.assignee
			? named
			: plan.kind === "research"
				? WEB_RESEARCH
				: deps.store.read(
						(db) =>
							deps.larm.snapshotInTransaction?.(db).development?.defaultAgent,
					);
	if (!feature && !assignee) {
		if (!plan.assignee && plan.kind === "development")
			return fallbackToFeature(turn, intake);
		await finish(turn, {
			state: "failed",
			say: plan.assignee
				? `指定の担当「${lineText(plan.assignee).slice(0, 80)}」を登録済みの担当から特定できませんでした。`
				: "既定の開発担当を特定できませんでした。",
		});
		return "done";
	}

	for (let attempt = 0; attempt < 2; attempt++) {
		const searched = await turn.act(
			TOOL_NAMES.search,
			{ query: (plan.query ?? plan.assignee ?? plan.request).slice(0, 2000) },
			undefined,
			feature ? (assignee ?? null) : assignee,
		);
		const candidates =
			"outcome" in searched
				? (searched.outcome.result as { candidates?: FeatureCandidate[] })
						.candidates
				: null;
		if (feature && plan.lookupOnly && candidates?.length) {
			const exact = exactFeature(named ?? plan.query ?? "", candidates);
			if (named && !exact) break;
			const listed = exact
				? [exact]
				: candidates.filter(({ role }) => role !== DEVELOPMENT_ROLE);
			if (!listed.length) break;
			await finish(turn, {
				state: "accepted",
				say: exact
					? [
							`「${titles(exact)}」が登録されています。`,
							lineText(exact.summary ?? ""),
						]
							.filter(Boolean)
							.join("\n")
					: [
							"登録済みの検索候補です。",
							...listed.map(
								(item) =>
									`- ${[titles(item), lineText(item.summary ?? "")].filter(Boolean).join("　")}`,
							),
						].join("\n"),
			});
			return "done";
		}
		const candidate = feature
			? await selectFeature(turn, intake, candidates ?? [], named)
			: candidates?.find((item) => item.id === assignee);
		if (
			!candidate ||
			(!feature &&
				["instant", "read", "session"].includes(candidate.execution ?? ""))
		)
			break;
		const delivered = await deliverCandidate(turn, intake, candidate, feature);
		if (delivered.status === "done") return "done";
		if (delivered.status === "retry") continue;
		if (!feature && plan.kind === "development" && !plan.assignee)
			return fallbackToFeature(turn, intake);
		await finish(turn, {
			state: "failed",
			say: `${titles(delivered.candidate)}に渡すための情報を読み取れませんでした。`,
		});
		return "done";
	}
	await finish(turn, {
		state: "failed",
		say: feature ? NO_FEATURE : UNAVAILABLE,
	});
	return "done";
}

/** Returns null for a normal reply, or the presentation of the work-intake result. */
export async function routeWorkIntake(turn: Turn): Promise<{
	screenOnly: boolean;
	artifactRequest?: ArtifactRequest;
	operationApplied?: boolean;
} | null> {
	const { deps, input } = turn;
	if (
		!deps.agency?.assignWorkInTransaction ||
		!deps.toolchains ||
		!input.routed ||
		!turn.canChoose
	)
		return null;
	const existing = deps.store.read((db) => workIntake(db, input.runId));
	if (existing?.state === "cancelled") return null;
	if (existing?.argumentMemory) {
		const proof = existing.argumentMemory;
		if (
			!deps.store.read((db) => argumentMemoryCurrent(db, deps.memory, proof))
		) {
			await deps.store.write((db) =>
				invalidateWorkArgumentMemory(db, input.runId),
			);
			return null;
		}
		input.argumentMemory = proof;
	}
	const intake = existing ?? (await prepareWorkIntake(turn));
	if (intake === "reply") return null;
	if (intake === "invalid") {
		log.warn("dialogue.work_intake_unclear");
		turn.answer("この発言から着手する内容を確定できませんでした。");
		return { screenOnly: false };
	}
	if ("kind" in intake) {
		const launchers = deps.store.readSnapshot((db) =>
			artifactLaunchers(deps, db),
		);
		const resolved = resolveArtifactOpen(
			launchers,
			intake.query,
			intake.kind === "read_screen_result",
		);
		if ("say" in resolved) {
			turn.answer(resolved.say);
			return { screenOnly: intake.screenOnly };
		}
		return {
			screenOnly: intake.screenOnly,
			artifactRequest: {
				kind: intake.kind,
				artifactRevisionId: resolved.artifactRevisionId,
				sources: intake.sources,
			},
		};
	}
	const exchangeBefore = turn.exchange.length;
	if (intake.state === "ready" && intake.plan) {
		const { plan, screenOnly } = intake;
		const current = (db: Database) =>
			currentWorkSources(deps, db, input.conversationId, intake.sources);
		if (!deps.store.read(current)) {
			await finish(turn, {
				state: "failed",
				say: "元の依頼か条件が更新されたため、着手していません。",
			});
			return {
				screenOnly: plan.kind === "conversation_operation" && screenOnly,
			};
		}
		if (plan.kind === "conversation_operation") {
			turn.protectOperation?.(current);
			if ("question" in plan) {
				turn.answer(plan.question);
				return { screenOnly, operationApplied: true };
			}
			return {
				screenOnly,
				operationApplied:
					(await turn.talk(
						plan.operation,
						screenOnly,
						undefined,
						(db) =>
							current(db) &&
							!generationStale(deps, db, input) &&
							byId(db, input.runId)?.status === "running",
					)) === true,
			};
		}
		if ((await deliver(turn, { ...intake, plan })) === "talk") {
			turn.exchange.length = exchangeBefore;
			turn.resetOffers();
			return null;
		}
	} else turn.answer(intake.say ?? "");
	// When a prerequisite is missing, the user needs the actual question to continue.
	const held = deps.store.read((db) => workIntake(db, input.runId));
	return { screenOnly: held?.state === "accepted" && held.screenOnly };
}

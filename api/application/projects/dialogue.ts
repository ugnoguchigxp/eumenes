import { z } from "zod";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	type Conversation,
} from "../../domains/conversation/contracts";
import type { DialogueService } from "../../domains/dialogue";
import type { PublicSubmit, Run } from "../../domains/dialogue/contracts";
import {
	projectOperations,
	projectTurnGuard,
	type ProjectToolOrigin,
	type Projects,
} from "../../domains/projects";
import { PROJECTS_TOOLCHAIN_ID } from "./adapter";
import type { createProjectToolDispatch } from "./toolchain";
import { sha256Hex } from "../../infrastructure/digest";

const key = z.string().min(1).max(80);
export const projectRouting = z.strictObject({
	action: z.enum([
		"ordinary",
		"new",
		"continue",
		"requirements",
		"approve",
		"revise",
		"decline",
		"hold",
		"status",
		"answer",
		"cancel",
		"clarify",
	]),
	projectId: z.uuid().nullable(),
	requestId: z.uuid().nullable(),
	folderId: z.uuid().nullable().optional(),
	requirementsQuestion: z
		.string()
		.trim()
		.min(1)
		.max(1200)
		.nullable()
		.optional(),
	delegations: z.array(key).max(20),
});
export type ProjectRouting = z.infer<typeof projectRouting>;
const storedRouting = projectRouting
	.omit({ requirementsQuestion: true })
	.extend({
		questionId: z.uuid().optional(),
		guard: projectTurnGuard.optional(),
	});
type ProjectTurn = NonNullable<ReturnType<Projects["turns"]["read"]>>;
type Context = ReturnType<Projects["turns"]["context"]>;
function replyTo(target: Context[number] | undefined) {
	return (
		target && {
			requestId: target.request.id,
			contactGeneration: target.request.contactGeneration,
		}
	);
}
export type ProjectIntent = (
	input: {
		conversationId: string;
		text: string;
		pending: Context;
		projects: { id: string; title: string }[];
		folders: { id: string; name: string }[];
		recent: ReadonlyArray<{ role: string; text: string }>;
	},
	signal: AbortSignal,
) => Promise<ProjectRouting>;

const unavailable = () => new Error("project_intent_unavailable");

function run(id: string, turn: ProjectTurn): Run {
	return {
		id,
		requestId: id,
		conversationId: turn.input.conversationId,
		sourceKind: "manual",
		utteranceId: null,
		scheduleId: null,
		occurrenceId: null,
		jobId: null,
		specialistSessionId: null,
		status: "completed",
		revision: turn.answer ? 2 : 1,
		inputMessageId: turn.input.id,
		answerMessageId: turn.answer?.id ?? null,
		createdAt: turn.input.createdAt,
		updatedAt: turn.answer?.createdAt ?? turn.input.createdAt,
		deadlineAt: null,
		error: null,
	};
}

export function projectDialogue(
	projects: Projects,
	classify: ProjectIntent,
	recent: (
		conversationId: string,
	) => ReadonlyArray<{ role: string; text: string }>,
	options: {
		wake(): void;
		dispatch: ReturnType<typeof createProjectToolDispatch>;
	},
) {
	const owner = CONVERSATION_DEFAULT_PRINCIPAL;
	const inflight = new Map<
		string,
		{ fingerprint: string; pending: Promise<Run> }
	>();
	const conversationFlights = new Map<string, Promise<Run>>();
	async function plan(
		origin: ProjectToolOrigin,
		projectId: string,
		requestId: string,
		signal: AbortSignal,
	) {
		try {
			await projects.plan(
				owner,
				projectId,
				requestId,
				signal,
				(db, _request, planned) =>
					projects.tools.presentInTransaction(db, owner, origin, planned),
			);
		} catch (error) {
			const reason = error instanceof Error ? error.message : null;
			await projects.turns.respond(
				owner,
				origin.intakeId,
				reason === "project_folder_required"
					? "要望を保存しました。プロジェクト画面で使うフォルダーを登録し、対象を選んでください。"
					: reason === "project_planner_unverified"
						? "要望を保存しました。保存条件の確認を済ませた計画用 Codex が利用できるまで保留します。"
						: reason === "project_directory_unavailable"
							? "作業フォルダーの内容を確認できなかったため、計画を保留しました。"
							: "要望を保存しました。計画が確定しなかったため、実装は始めていません。",
			);
		}
	}
	async function submit(
		input: PublicSubmit,
		ordinary: DialogueService["submit"],
		requireOpen: () => void,
	): Promise<Run> {
		const explicitProject = input.toolchainId === PROJECTS_TOOLCHAIN_ID;
		// Other pinned screens and ongoing specialists keep their own intake.
		if (
			!input.text ||
			(input.toolchainId && !explicitProject) ||
			(input.addressee &&
				("screen" in input.addressee || input.addressee.sessionId))
		)
			return ordinary(input);
		requireOpen();
		const staged = await projects.stage(owner, {
			requestId: input.requestId,
			conversationId: input.conversationId,
			text: input.text,
		});
		const beforeGeneral = (
			db: Parameters<Projects["turns"]["generalInTransaction"]>[0],
		) =>
			projects.turns.generalInTransaction(
				projects.transactions.writer(db),
				owner,
				input.requestId,
			);
		if (staged.route === "general") {
			if (explicitProject) throw unavailable();
			return ordinary(input, beforeGeneral);
		}
		const replay = projects.turns.read(owner, input.requestId);
		if (replay?.answer) return run(input.requestId, replay);
		const signal = AbortSignal.timeout(110_000);
		const pending = projects.turns.context(owner, input.conversationId);
		const folders = projects.folders.candidates(owner);
		const candidates = projects
			.list(owner)
			.slice(0, 30)
			.map(({ id, title }) => ({ id, title }));
		const prior = storedRouting.safeParse(
			projects.turns.action(owner, input.requestId),
		);
		const intent = prior.success
			? prior
			: await classify(
					{
						conversationId: input.conversationId,
						text: input.text,
						pending,
						projects: candidates,
						folders,
						recent: recent(input.conversationId),
					},
					signal,
				).then(
					(value) => projectRouting.safeParse(value),
					() => null,
				);
		requireOpen();
		if (!intent?.success) throw unavailable();
		const selected: ProjectRouting = intent.data;
		const { requirementsQuestion: question, ...choice } = selected;
		if (choice.action === "clarify") throw unavailable();
		if (choice.action === "ordinary") {
			if (replay || explicitProject) throw unavailable();
			return ordinary(input, beforeGeneral);
		}
		const target = pending.find(
			({ request }) =>
				request.id === choice.requestId &&
				request.projectId === choice.projectId,
		);
		const continuing = choice.action === "continue";
		const starting = choice.action === "new" || continuing;
		if (continuing && !candidates.some(({ id }) => id === choice.projectId))
			throw unavailable();
		if (!starting && !target) throw unavailable();
		const requirementsReply = choice.action === "requirements";
		const requirementsQuestionId = target?.requirements?.question.id;
		if (!prior.success && requirementsReply && !requirementsQuestionId)
			throw unavailable();
		const selectedFolder =
			choice.folderId ??
			(choice.action === "new" && folders.length === 1
				? folders[0]?.id
				: undefined);
		if (selectedFolder && !folders.some(({ id }) => id === selectedFolder))
			throw unavailable();
		const questionId =
			choice.action === "answer"
				? prior.success
					? prior.data.questionId
					: target?.question?.id
				: undefined;
		const attachments = !!(
			input.attachmentIds?.length || input.fileIds?.length
		);
		const assess =
			!prior.success && !attachments && (starting || requirementsReply);
		if (assess && question === undefined) throw unavailable();
		const saved = await projects.settleProject(owner, input.requestId, {
			action: attachments
				? undefined
				: {
						...choice,
						questionId,
						guard: {
							presentationId: target?.request.presentationId ?? null,
							versionHash: target?.version?.hash ?? null,
						},
					},
			revise: choice.action === "revise" && !attachments,
			requirements: assess
				? {
						question: question ?? null,
						replyTo: requirementsReply ? requirementsQuestionId! : null,
					}
				: undefined,
			folderId:
				choice.action === "new" || continuing ? selectedFolder : undefined,
			projectId:
				choice.action === "new" ? undefined : (choice.projectId ?? undefined),
			replyTo: starting ? undefined : replyTo(target),
		});
		if (
			target &&
			!starting &&
			choice.action !== "revise" &&
			target.request.id !== saved.requestId
		)
			throw unavailable();
		const settled = projects.turns.read(owner, input.requestId)!;
		if (settled.answer) return run(input.requestId, settled);
		if (attachments) {
			await projects.turns.respond(
				owner,
				input.requestId,
				"要望は案件に保存しました。添付を扱える保護実行経路の確認が必要なため保留しています。",
			);
		} else {
			const origin = {
				intakeId: input.requestId,
				messageId: saved.id,
				conversationId: input.conversationId,
			};
			const operation = projectOperations[choice.action];
			try {
				const result = await options.dispatch(operation, origin);
				if (
					result.state === "planning" &&
					result.projectId &&
					result.requestId
				) {
					if (choice.action === "revise") options.wake();
					await plan(origin, result.projectId, result.requestId, signal);
				}
				if (
					result.state === "approved" ||
					result.state === "answered" ||
					result.state === "cancelled"
				)
					options.wake();
			} catch (error) {
				const reason = error instanceof Error ? error.message : null;
				if (
					reason !== "project_execution_unverified" &&
					reason !== "project_directory_changed"
				)
					throw error;
				await projects.turns.respond(
					owner,
					input.requestId,
					reason === "project_directory_changed"
						? "計画を提示したときから作業フォルダーが変わったため、着手を保留しました。現在の内容で計画を作り直してください。"
						: "保存条件を確認できた担当が揃わないため、実装の受付を保留しています。",
				);
			}
		}
		return run(input.requestId, projects.turns.read(owner, input.requestId)!);
	}
	return {
		submit(
			input: PublicSubmit,
			ordinary: DialogueService["submit"],
			requireOpen: () => void = () => {},
		) {
			const fingerprint = sha256Hex(JSON.stringify(input));
			const current = inflight.get(input.requestId);
			if (current) {
				if (current.fingerprint !== fingerprint)
					return Promise.reject(new Error("request_conflict"));
				return current.pending;
			}
			const prior = conversationFlights.get(input.conversationId);
			const pending = (
				prior
					? prior
							.catch(() => undefined)
							.then(() => submit(input, ordinary, requireOpen))
					: submit(input, ordinary, requireOpen)
			).finally(() => {
				inflight.delete(input.requestId);
				if (conversationFlights.get(input.conversationId) === pending)
					conversationFlights.delete(input.conversationId);
			});
			inflight.set(input.requestId, { fingerprint, pending });
			conversationFlights.set(input.conversationId, pending);
			return pending;
		},
		get(id: string) {
			const turn = projects.turns.read(owner, id);
			return turn ? run(id, turn) : null;
		},
		list(conversationId: string) {
			return projects.turns
				.list(owner, conversationId)
				.map(({ id, ...turn }) => run(id, turn));
		},
		resources: (id: string) => projects.documents(owner, id),
		display: (conversation: Conversation) =>
			projectDisplay(projects, owner, conversation),
	};
}

function projectDisplay(
	projects: Projects,
	owner: string,
	conversation: Conversation,
): Conversation {
	const turns = projects.turns.list(owner, conversation.id);
	const runs = new Map(
		turns.flatMap(({ id, input, answer }) => [
			[input.id, id] as const,
			...(answer ? [[answer.id, id] as const] : []),
		]),
	);
	const messages = projects
		.conversation(owner, conversation.id)
		.map((message) => ({
			...message,
			runId: runs.get(message.id) ?? null,
		}));
	for (const report of projects.workflow.conversationReports(
		owner,
		conversation.id,
	))
		messages.push({
			id: report.id,
			projectId: report.projectId,
			requestId: report.requestId,
			conversationId: report.conversationId,
			text:
				report.status === "completed"
					? "作業が完了しました。完了報告を開けます。"
					: "作業報告を保存しました。報告と残件を確認できます。",
			role: "assistant",
			createdAt: report.createdAt,
			runId: null,
		});
	for (const { question } of projects.turns.context(owner, conversation.id)) {
		if (!question || question.delivery !== "waiting") continue;
		messages.push({
			id: question.id,
			projectId: question.projectId,
			requestId: question.requestId,
			conversationId: conversation.id,
			role: "assistant",
			text: question.options?.length
				? `${question.prompt}\n${question.options.join(" / ")}`
				: question.prompt,
			createdAt: question.createdAt,
			runId: null,
		});
	}
	return {
		...conversation,
		revision: conversation.revision + messages.length,
		messages: [...conversation.messages, ...messages].sort((a, b) =>
			a.createdAt.localeCompare(b.createdAt),
		),
	};
}

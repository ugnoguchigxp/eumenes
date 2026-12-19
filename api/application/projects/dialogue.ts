import { z } from "zod";
import {
	CONVERSATION_DEFAULT_PRINCIPAL,
	type Conversation,
} from "../../domains/conversation/contracts";
import type { DialogueService } from "../../domains/dialogue";
import type { PublicSubmit, Run } from "../../domains/dialogue/contracts";
import type { Projects } from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";

const key = z.string().min(1).max(80);
export const projectRouting = z.strictObject({
	action: z.enum([
		"ordinary",
		"new",
		"continue",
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
	delegations: z.array(key).max(20),
});
export type ProjectRouting = z.infer<typeof projectRouting>;
const storedRouting = projectRouting.extend({
	questionId: z.uuid().optional(),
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
		answer?: (input: {
			projectId: string;
			requestId: string;
			questionId: string;
			replyId: string;
			text: string;
			conversationId: string;
			contactGeneration: number;
		}) => Promise<boolean>;
		cancel?: (input: {
			projectId: string;
			requestId: string;
			replyId: string;
			conversationId: string;
			contactGeneration: number;
		}) => Promise<boolean>;
	},
) {
	const owner = CONVERSATION_DEFAULT_PRINCIPAL;
	const inflight = new Map<
		string,
		{ fingerprint: string; pending: Promise<Run> }
	>();
	const conversationFlights = new Map<string, Promise<Run>>();
	async function plan(
		intakeId: string,
		projectId: string,
		requestId: string,
		signal: AbortSignal,
	) {
		try {
			const planned = await projects.plan(owner, projectId, requestId, signal);
			await projects.turns.respond(
				owner,
				intakeId,
				planned.workspaceName
					? `作業フォルダーは「${planned.workspaceName}」です。この計画で実装を始めていいですか？`
					: "この計画で実装を始めていいですか？",
				planned.version.id,
			);
		} catch (error) {
			await projects.turns.respond(
				owner,
				intakeId,
				error instanceof Error && error.message === "project_folder_required"
					? "要望を保存しました。プロジェクト画面で使うフォルダーを登録し、対象を選んでください。"
					: error instanceof Error &&
						  error.message === "project_planner_unverified"
						? "要望を保存しました。保存条件の確認を済ませた計画用 Codex が利用できるまで保留します。"
						: "要望を保存しました。計画が確定しなかったため、実装は始めていません。",
			);
		}
	}
	async function submit(
		input: PublicSubmit,
		ordinary: DialogueService["submit"],
	): Promise<Run> {
		// These explicit toolchain and media submissions have their own established routing.
		if (
			!input.text ||
			input.toolchainId ||
			(input.addressee &&
				("screen" in input.addressee || input.addressee.sessionId))
		)
			return ordinary(input);
		const staged = await projects.stage(owner, {
			requestId: input.requestId,
			conversationId: input.conversationId,
			text: input.text,
		});
		const beforeGeneral = (
			db: Parameters<Projects["turns"]["generalInTransaction"]>[0],
		) => projects.turns.generalInTransaction(db, owner, input.requestId);
		if (staged.route === "general") return ordinary(input, beforeGeneral);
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
		if (!intent?.success || intent.data.action === "clarify")
			throw unavailable();
		const choice = intent.data;
		if (choice.action === "ordinary") {
			if (replay) throw unavailable();
			return ordinary(input, beforeGeneral);
		}
		const target = pending.find(
			({ request }) =>
				request.id === choice.requestId &&
				request.projectId === choice.projectId,
		);
		const continuing = choice.action === "continue";
		if (continuing && !candidates.some(({ id }) => id === choice.projectId))
			throw unavailable();
		if (choice.action !== "new" && !continuing && !target) throw unavailable();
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
		const saved = await projects.settleProject(owner, input.requestId, {
			action: { ...choice, questionId },
			revise: choice.action === "revise",
			folderId:
				choice.action === "new" || continuing ? selectedFolder : undefined,
			projectId:
				choice.action === "new" ? undefined : (choice.projectId ?? undefined),
			replyTo: continuing ? undefined : replyTo(target),
		});
		if (
			target &&
			!continuing &&
			choice.action !== "revise" &&
			target.request.id !== saved.requestId
		)
			throw unavailable();
		if (input.attachmentIds?.length || input.fileIds?.length) {
			await projects.turns.respond(
				owner,
				input.requestId,
				"要望は案件に保存しました。添付を扱える保護実行経路の確認が必要なため保留しています。",
			);
		} else if (
			choice.action === "new" ||
			continuing ||
			choice.action === "revise"
		) {
			if (choice.action === "revise") options.wake();
			await plan(input.requestId, saved.projectId, saved.requestId, signal);
		} else if (choice.action === "status") {
			const active = projects
				.workspace(owner)
				.active.filter((task) => task.requestId === saved.requestId);
			await projects.turns.respond(
				owner,
				input.requestId,
				active.length
					? active.map((task) => `${task.label} · ${task.status}`).join("\n")
					: "実行中のタスクはありません。計画と過去の結果はプロジェクトから確認できます。",
			);
		} else if (choice.action === "cancel") {
			const stopped = await options.cancel?.({
				projectId: saved.projectId,
				requestId: saved.requestId,
				replyId: saved.id,
				conversationId: input.conversationId,
				contactGeneration: target!.request.contactGeneration,
			});
			await projects.turns.respond(
				owner,
				input.requestId,
				stopped
					? "停止を依頼しました。作業場所は担当の停止を確認してから解放します。"
					: "停止できる実行はありません。",
			);
			if (stopped) options.wake();
		} else if (choice.action === "answer") {
			const sent =
				questionId &&
				target?.question?.id === questionId &&
				(await options.answer?.({
					projectId: saved.projectId,
					requestId: saved.requestId,
					questionId,
					replyId: saved.id,
					text: saved.text,
					conversationId: input.conversationId,
					contactGeneration: target!.request.contactGeneration,
				}));
			await projects.turns.respond(
				owner,
				input.requestId,
				sent
					? "回答を担当に渡すために受け付けました。"
					: "回答を送れる有効な質問がありません。",
			);
			if (sent) options.wake();
		} else {
			const current = target!;
			if (
				!current.version ||
				!current.request.presentationId ||
				(choice.action !== "approve" &&
					choice.action !== "decline" &&
					choice.action !== "hold")
			)
				throw unavailable();
			try {
				const result = await projects.decide(owner, {
					operationId: input.requestId,
					projectId: saved.projectId,
					requestId: saved.requestId,
					presentationId: current.request.presentationId,
					versionHash: current.version.hash,
					conversationId: input.conversationId,
					contactGeneration: current.request.contactGeneration,
					replyId: saved.id,
					decision: choice.action,
					delegations: choice.delegations,
				});
				await projects.turns.respond(
					owner,
					input.requestId,
					result.executionRef
						? "了承を記録し、実装を受け付けました。"
						: "実装を開始せず、判断を保存しました。",
				);
				if (result.executionRef) options.wake();
			} catch (error) {
				if (
					!(error instanceof Error) ||
					error.message !== "project_execution_unverified"
				)
					throw error;
				await projects.turns.respond(
					owner,
					input.requestId,
					"保存条件を確認できた担当が揃わないため、実装の受付を保留しています。",
				);
			}
		}
		return run(input.requestId, projects.turns.read(owner, input.requestId)!);
	}
	return {
		submit(input: PublicSubmit, ordinary: DialogueService["submit"]) {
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
					? prior.catch(() => undefined).then(() => submit(input, ordinary))
					: submit(input, ordinary)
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
			text: report.body,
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

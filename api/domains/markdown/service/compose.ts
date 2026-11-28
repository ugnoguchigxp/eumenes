import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import { documentName } from "../../../infrastructure/markdown-filename";
import type { QueueService } from "../../queue";
import {
	MARKDOWN_COMPOSE_OWNER,
	composeAnswer,
	type ComposeHost,
	type ComposeRequest,
} from "../contracts/compose";
import {
	composition,
	forgetComposition,
	insertComposition,
	saveComposition,
	type Composition,
} from "../repository/compose";
import type { createGeneratedDocuments } from "./generated";
import { writeComposition, type ComposeOutcome } from "./compose-writing";
import { compositionView } from "./compose-view";
import type { GeneratedHost } from "../contracts/generated";

const kind = "markdown.compose";
const payload = z.strictObject({ id: z.uuid() });
const terminal = new Set(["completed", "partial", "failed", "cancelled"]);

function fail(db: Database, work: Composition, code: string) {
	work.state = "failed";
	work.jobId = null;
	work.code = code;
	saveComposition(db, work);
}

/** The generated receipt is adopted with the current composition authority. */
function generatedComposeOwner<Receipt>(
	value: ComposeHost<Receipt>,
	valid: (db: Database, work: Composition) => boolean,
	bindingCurrent: (db: Database, work: Composition) => boolean,
): GeneratedHost {
	return {
		visibleInTransaction(db, id) {
			const work = composition(db, id);
			return !!work && work.adopted && valid(db, work);
		},
		validInTransaction(db, id) {
			const work = composition(db, id);
			return (
				!!work &&
				work.state === "saving" &&
				work.deadline > Date.now() &&
				bindingCurrent(db, work) &&
				valid(db, work)
			);
		},
		writeLocal: value.writeLocal,
		hasLocal: value.hasLocal,
		forgetLocal: value.forgetLocal,
		settledInTransaction(db, input, archive) {
			const work = composition(db, input.id);
			if (!work || work.state !== "saving") return;
			if (
				work.deadline <= Date.now() ||
				!bindingCurrent(db, work) ||
				!valid(db, work)
			) {
				fail(db, work, "markdown_compose_source_changed");
				return;
			}
			work.adopted = true;
			saveComposition(db, work);
			if (archive.state !== "saved")
				value.onArchiveFailureInTransaction?.(db, work.source, archive);
		},
	};
}

export function createMarkdownCompose<Receipt>(options: {
	store: SqliteStore;
	queue: QueueService;
	generated: ReturnType<typeof createGeneratedDocuments>;
	bindingCurrentInTransaction(
		db: Database,
		work: Pick<ComposeRequest, "toolchainRevisionId" | "bindingRevisionId">,
	): boolean;
}) {
	const { store, queue, generated } = options;
	const bindingCurrent = options.bindingCurrentInTransaction;
	let host: ComposeHost<Receipt> | undefined;
	const aborted = new Set<string>();
	function available() {
		return !!host;
	}
	function valid(db: Database, work: Composition) {
		return (
			!!host &&
			host.sources.validInTransaction(db, work.source) &&
			(!work.answer ||
				host.sources.response(db, work.source, work.answer.messageId)
					?.digest === work.answer.digest) &&
			(work.draft?.references.every((ref) =>
				host!.sources.validReferenceInTransaction(db, work.source, ref),
			) ??
				true)
		);
	}
	function current(db: Database, id: string, jobId: string) {
		const work = composition(db, id);
		if (
			!work ||
			work.jobId !== jobId ||
			work.state !== "active" ||
			work.deadline <= Date.now() ||
			!bindingCurrent(db, work) ||
			!valid(db, work)
		)
			throw new Error("markdown_compose_source_changed");
		return work;
	}
	function enqueue(db: Database, work: Composition) {
		work.jobId = queue.enqueueInTransaction(db, {
			scope: "markdown",
			kind,
			dedupeKey: `${work.id}:${work.revision}`,
			subjectRef: work.id,
			payload: { id: work.id },
			lane: "background",
			resourceKey: "inference.aux",
			deadlineAtMs: work.deadline,
			maxAttempts: 1,
		}).job.id;
	}

	queue.registerHandler<
		z.infer<typeof payload>,
		Composition,
		ComposeOutcome<Receipt>
	>({
		kind,
		payloadVersions: [1],
		schema: payload,
		recovery: "replay_safe",
		prepareInTransaction(db, claim) {
			try {
				return {
					status: "ready",
					input: current(db, claim.payload.id, claim.jobId),
				};
			} catch {
				return { status: "stale", reason: "markdown_compose_source_changed" };
			}
		},
		execute(input, { signal }) {
			return writeComposition({
				store,
				host: host!,
				input,
				signal,
				id: input.id,
				jobId: input.jobId!,
				answer: input.answer?.text ?? null,
				assertCurrent: (db) => {
					current(db, input.id, input.jobId!);
				},
			});
		},
		classify: () => "fail",
		// The public control owns the composition transition and cancels this queue job within it.
		cancelInTransaction() {},
		settleInTransaction(db, claim, _input, outcome) {
			const work = composition(db, claim.payload.id);
			if (!work || work.jobId !== claim.jobId || work.state !== "active")
				return "stale";
			if (
				outcome.type !== "success" ||
				work.deadline <= Date.now() ||
				!bindingCurrent(db, work) ||
				!valid(db, work)
			) {
				fail(
					db,
					work,
					outcome.type === "failed" || outcome.type === "interrupted"
						? outcome.errorCode
						: "markdown_compose_source_changed",
				);
				return "applied";
			}
			const output = outcome.result;
			work.modelCalls -= output.receipts.length;
			work.searches -= output.searches;
			if ("draft" in output) work.draft = output.draft;
			if (
				!valid(db, work) ||
				!output.receipts.every((receipt) =>
					host!.acceptInTransaction(db, receipt),
				)
			) {
				fail(db, work, "markdown_compose_source_changed");
				return "applied";
			}
			work.jobId = null;
			if ("question" in output) {
				if (work.modelCalls < 2) {
					fail(db, work, "markdown_compose_call_limit");
					return "applied";
				}
				work.state = "waiting_user";
				work.question = { id: crypto.randomUUID(), prompt: output.question };
				saveComposition(db, work);
				return "applied";
			}
			work.state = "saving";
			work.question = null;
			saveComposition(db, work);
			const title = output.draft.title;
			generated.startInTransaction(db, {
				id: work.id,
				ownerRef: `${MARKDOWN_COMPOSE_OWNER}:${work.id}`,
				conversationId: work.source.conversationId,
				sourceRunId: work.source.runId,
				title,
				markdown: output.markdown,
				namespace: "eumenes",
				path: `research/${documentName(title) || "まとめ"}_${work.id}.md`,
			});
			return "applied";
		},
	});
	function viewInTransaction(db: Database, id: string) {
		const work = composition(db, id);
		if (!work || (work.state !== "cancelled" && !host)) return null;
		const document =
			work.state === "saving" ? generated.currentInTransaction(db, id) : null;
		const job = work.jobId ? queue.getInTransaction(db, work.jobId) : null;
		const accessible = work.state !== "cancelled" && valid(db, work);
		return compositionView({
			work,
			document,
			job,
			accessible,
			bindingAvailable: work.adopted || bindingCurrent(db, work),
		});
	}
	function stop(db: Database, work: Composition, forget: boolean) {
		if (work.jobId) {
			queue.cancelInTransaction(db, work.jobId, "markdown_compose_cancelled");
			aborted.add(work.jobId);
		}
		generated.cancelInTransaction(db, work.id, forget);
		if (forget) forgetComposition(db, work.id);
		else {
			work.state = "cancelled";
			work.jobId = null;
			work.question = null;
			work.draft = null;
			saveComposition(db, work);
		}
	}
	return {
		available,
		configure(value: ComposeHost<Receipt>) {
			host = value;
			generated.configureOwner(
				MARKDOWN_COMPOSE_OWNER,
				generatedComposeOwner(value, valid, bindingCurrent),
			);
			store.onCommit(() => {
				if (aborted.size) {
					queue.flushCancellations([...aborted]);
					aborted.clear();
				}
				generated.flush();
			});
		},
		viewInTransaction,
		startInTransaction(db: Database, input: ComposeRequest) {
			if (
				!host?.sources.validInTransaction(db, input.source) ||
				input.deadline <= Date.now() ||
				!bindingCurrent(db, input)
			)
				throw new Error("markdown_compose_source_changed");
			const work: Composition = {
				...input,
				id: crypto.randomUUID(),
				state: "active",
				revision: 0,
				jobId: null,
				question: null,
				answer: null,
				draft: null,
				adopted: false,
				code: null,
			};
			enqueue(db, work);
			insertComposition(db, work);
			return viewInTransaction(db, work.id)!;
		},
		controlInTransaction(
			db: Database,
			conversationId: string,
			input: {
				workRef: string;
				expectedRevision: number;
				action: string;
				questionRef?: string;
				input?: unknown;
			},
			messageId?: string,
		) {
			const work = composition(db, input.workRef);
			const view = viewInTransaction(db, input.workRef);
			if (!work || !view || work.source.conversationId !== conversationId)
				throw new Error("execution_not_found");
			if (input.action === "status") return view;
			if (input.expectedRevision !== work.revision)
				throw new Error("execution_revision_conflict");
			if (terminal.has(view.status)) throw new Error("execution_terminal");
			if (input.action === "cancel") stop(db, work, false);
			else {
				if (
					input.action !== "answer" ||
					work.state !== "waiting_user" ||
					!work.question ||
					work.question.id !== input.questionRef
				)
					throw new Error("markdown_compose_control_unsupported");
				const answer =
					host &&
					messageId &&
					host.sources.response(db, work.source, messageId);
				composeAnswer.parse(input.input);
				if (!answer) throw new Error("markdown_compose_answer_changed");
				work.answer = answer;
				work.question = null;
				work.state = "active";
				enqueue(db, work);
				saveComposition(db, work);
			}
			return viewInTransaction(db, work.id)!;
		},
		cancelInTransaction(db: Database, conversationId: string, id: string) {
			const work = composition(db, id);
			const view = viewInTransaction(db, id);
			if (
				work?.source.conversationId === conversationId &&
				view &&
				!terminal.has(view.status)
			)
				stop(db, work, false);
		},
		forgetInTransaction(db: Database, id: string) {
			const work = composition(db, id);
			if (work) stop(db, work, true);
		},
	};
}

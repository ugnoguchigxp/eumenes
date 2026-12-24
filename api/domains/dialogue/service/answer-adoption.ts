import type { Database } from "bun:sqlite";
import type { Run } from "../contracts";
import {
	parseAnswerAdoption,
	type AnswerAdoptionInference,
} from "../../inference";
import { answerRun } from "../repository/answer-adoption";
import type { DialogueDeps } from "./context";
import type { GenerationHandler } from "./generation-settle";

type AuthorityDeps = Pick<DialogueDeps, "queue"> & {
	larm: Pick<
		AnswerAdoptionInference,
		"bindAnswerAuthorityInTransaction" | "prepareAnswerAdoptionInTransaction"
	>;
};

type Claim = Parameters<GenerationHandler["prepareInTransaction"]>[1];

/** Ordinary typed turns use the same run and job the Writer uses to adopt the answer. */
export function bindTextAnswerAuthority(
	deps: AuthorityDeps,
	tx: Database,
	run: Run,
	requestId: string | null | undefined,
	claim?: Claim,
	reserved?: () => boolean,
): boolean {
	if (
		run.sourceKind !== "manual" ||
		run.specialistSessionId ||
		run.pinnedToolchainId
	)
		return false;
	return bindRunAnswerAuthority(deps, tx, run, requestId, claim, reserved);
}

export function bindRunAnswerAuthority(
	{ larm, queue }: AuthorityDeps,
	tx: Database,
	run: Run,
	requestId: string | null | undefined,
	claim?: Pick<Claim, "jobId" | "owner" | "attempt" | "generation">,
	reserved?: () => boolean,
): boolean {
	if (
		!requestId ||
		!larm.bindAnswerAuthorityInTransaction ||
		!larm.prepareAnswerAdoptionInTransaction
	)
		return false;
	const { id, revision } = run;
	return larm.bindAnswerAuthorityInTransaction(tx, requestId, (db) => {
		const current = answerRun(db, id);
		if (!current && claim && reserved?.()) {
			const job = queue.getInTransaction(db, claim.jobId);
			return job?.state === "running" &&
				job.owner === claim.owner &&
				job.attempt === claim.attempt &&
				job.generation === claim.generation
				? "running"
				: null;
		}
		if (!current) return null;
		if (current.status === "queued") return "queued";
		if (current.status !== "running") {
			if (
				current.status === "completed" &&
				claim &&
				current.job_id === claim.jobId &&
				current.revision === revision + 1
			) {
				const adoption = parseAnswerAdoption(current.answer_adoption);
				if (adoption?.requestId === requestId) return adoption;
			}
			return "ended";
		}
		if (
			!claim ||
			current.job_id !== claim.jobId ||
			current.revision !== revision
		)
			return null;
		const job = queue.getInTransaction(db, claim.jobId);
		return job?.state === "running" &&
			job.owner === claim.owner &&
			job.attempt === claim.attempt &&
			job.generation === claim.generation
			? "running"
			: null;
	});
}

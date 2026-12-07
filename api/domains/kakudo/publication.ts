import type { Database } from "bun:sqlite";
import { getLogger } from "../../infrastructure/logger";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { ExecutionResult } from "../tool-runtime";
import type { TestPlanResult } from "./contracts";
import { finish, nextPublication, rowOf, type Row } from "./repository";

const log = getLogger("kakudo");
type AdoptedPlan = Extract<
	TestPlanResult,
	{ status: "complete" | "conditional" | "partial" }
>;

export interface PlanArtifacts {
	put(input: {
		id: string;
		conversationId: string;
		kind: "detail" | "args";
		text: string;
	}): Promise<void>;
	link(id: string, conversationId: string): string | undefined;
	forget(id: string, conversationId: string): void;
}

export function createPlanPublication({
	store,
	artifacts,
	now,
}: {
	store: SqliteStore;
	artifacts?: PlanArtifacts;
	now: () => number;
}) {
	let closed = false;

	function deleteFiles(row: Row) {
		artifacts?.forget(row.detail_id, row.conversation_id);
		artifacts?.forget(row.args_id, row.conversation_id);
	}

	function artifactFailure(result: ExecutionResult, missing: string) {
		return {
			...result,
			status: "partial" as const,
			missing: [...result.missing, missing],
		};
	}

	function publicationInterrupted(db: Database, row: Row, message: string) {
		const summary: ExecutionResult = JSON.parse(row.result_json!);
		finish(db, row, artifactFailure(summary, message));
	}

	async function putArtifact(row: Row, kind: "detail" | "args", value: string) {
		try {
			await artifacts?.put({
				id: kind === "detail" ? row.detail_id : row.args_id,
				conversationId: row.conversation_id,
				kind,
				text: value,
			});
		} catch {
			log.warn("kakudo.artifact_failed", { operationId: row.id, reason: kind });
		}
	}

	async function publish(row: Row) {
		const plan: AdoptedPlan = JSON.parse(row.adopted_json!);
		const args = plan.data.plan.pytestArgs;
		if (now() < row.deadline) {
			await putArtifact(row, "detail", JSON.stringify(plan, null, 2) + "\n");
			if (args) await putArtifact(row, "args", args);
		}
		const kept = await store.write(
			(db) => {
				const current = rowOf(db, row.id);
				if (
					current?.state !== "publishing" ||
					current.revision !== row.revision ||
					current.conversation_id !== row.conversation_id ||
					current.job_id !== row.job_id
				)
					return false;
				if (now() >= current.deadline) {
					publicationInterrupted(
						db,
						current,
						"依頼の期限までに明細ファイルを共有できませんでした。",
					);
					return false;
				}
				let result: ExecutionResult = JSON.parse(current.result_json!);
				const detail = artifacts?.link(row.detail_id, row.conversation_id);
				const argsLink = args
					? artifacts?.link(row.args_id, row.conversation_id)
					: undefined;
				if (!detail)
					result = artifactFailure(
						result,
						"テスト計画の明細 JSON を保存できませんでした。",
					);
				if (args && !argsLink)
					result = artifactFailure(
						result,
						"pytest の引数ファイルを保存できませんでした。",
					);
				result.links = [detail, argsLink].filter(
					(link): link is string => !!link,
				);
				finish(db, current, result);
				return true;
			},
			{ reserved: true },
		);
		if (!kept) deleteFiles(row);
	}

	let publication: Promise<void> | undefined;
	let retry: ReturnType<typeof setTimeout> | undefined;
	function schedulePublication() {
		if (closed || publication || retry) return;
		publication = Promise.resolve()
			.then(async () => {
				while (!closed) {
					const row = store.read(nextPublication);
					if (!row) return;
					await publish(row);
				}
			})
			.catch(() => {
				log.warn("kakudo.publication_pending", { reason: "settlement_failed" });
				if (closed) return;
				retry = setTimeout(() => {
					retry = undefined;
					schedulePublication();
				}, 250);
				retry.unref();
			})
			.finally(() => {
				publication = undefined;
			});
	}

	return {
		deleteFiles,
		interrupt: publicationInterrupted,
		schedule: schedulePublication,
		async close() {
			closed = true;
			if (retry) clearTimeout(retry);
			await publication;
		},
	};
}

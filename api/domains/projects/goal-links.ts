import type { Database } from "bun:sqlite";
import type { ProjectRequest } from "./contracts";
import { describePreparation } from "./preparation-status";
import { preparationProgress } from "./repository/preparation-progress";
import * as rows from "./repository";
import { reportConditions, reports } from "./repository/results";
import { requestState } from "./repository/sources";
import type { Options } from "./ports";

export type ProjectGoalVersion = { goalId: string; revision: number };

function tableAvailable(db: Database) {
	return !!db
		.query("SELECT 1 FROM sqlite_master WHERE name='project_goal_links'")
		.get();
}

export function readProjectGoalLinks(
	transactions: NonNullable<Options["transactions"]>,
	links: ReturnType<typeof projectGoalLinks>,
) {
	return {
		source: (db: Database, owner: string, cid: string, id: string) =>
			transactions.read(db, (project) => links.source(project, owner, cid, id)),
		status: (db: Database, owner: string, goal: ProjectGoalVersion) =>
			transactions.read(db, (project) => links.status(project, owner, goal)),
	};
}

function linkOf(db: Database, projectId: string, requestId: string) {
	if (!tableAvailable(db)) return null;
	return db
		.query<ProjectGoalVersion, [string, string]>(
			"SELECT goal_id AS goalId,revision FROM project_goal_links WHERE project_id=? AND request_id=?",
		)
		.get(projectId, requestId);
}

export function projectGoalLinks(
	current?: (goal: ProjectGoalVersion) => boolean,
) {
	return {
		current(db: Database, projectId: string, requestId: string) {
			const link = linkOf(db, projectId, requestId);
			return !link || current?.(link) === true;
		},
		link(
			db: Database,
			goal: ProjectGoalVersion,
			request: ProjectRequest,
			sourceId: string,
		) {
			const previous = db
				.query<{ projectId: string; requestId: string }, [string, number]>(
					"SELECT project_id AS projectId,request_id AS requestId FROM project_goal_links WHERE goal_id=? AND revision=?",
				)
				.get(goal.goalId, goal.revision);
			if (previous?.requestId === request.id) return;
			if (
				previous &&
				(previous.projectId !== request.projectId ||
					requestState(db, previous.projectId, previous.requestId) ===
						"current")
			)
				throw new Error("project_goal_already_linked");
			db.run(
				"INSERT INTO project_goal_links(goal_id,revision,project_id,request_id,source_id) VALUES(?,?,?,?,?) ON CONFLICT(goal_id,revision) DO UPDATE SET request_id=excluded.request_id,source_id=excluded.source_id",
				[goal.goalId, goal.revision, request.projectId, request.id, sourceId],
			);
		},
		carry(
			db: Database,
			prior: ProjectRequest,
			next: ProjectRequest,
			source: string,
		) {
			const link = linkOf(db, prior.projectId, prior.id);
			if (link) this.link(db, link, next, source);
		},
		source(db: Database, owner: string, conversationId: string, id: string) {
			const message = rows.message(db, owner, id);
			return message?.role === "user" &&
				message.conversationId === conversationId &&
				requestState(db, message.projectId, message.requestId) !== "withdrawn"
				? message
				: null;
		},
		status(db: Database, owner: string, goal: ProjectGoalVersion) {
			if (!tableAvailable(db)) return null;
			const link = db
				.query<
					{ revision: number; projectId: string; requestId: string },
					[string, string]
				>(
					`SELECT l.revision,l.project_id AS projectId,l.request_id AS requestId
					FROM project_goal_links l JOIN projects p ON p.id=l.project_id
					WHERE p.owner=? AND l.goal_id=? ORDER BY l.revision DESC LIMIT 1`,
				)
				.get(owner, goal.goalId);
			if (!link) return null;
			const request = rows.readRequest(db, link.projectId, link.requestId);
			if (
				!request ||
				requestState(db, link.projectId, link.requestId) !== "current"
			)
				return {
					text: "関連する開発案件は取り消しまたは改訂されています。",
					complete: false,
				};
			if (link.revision !== goal.revision)
				return {
					text: "目標が改訂されました。現行版と開発案件の対応を確認してください。",
					complete: false,
				};
			const progress = preparationProgress(
				db,
				owner,
				request.conversationId,
				request.id,
			);
			if (!progress)
				return {
					text: "開発案件で、準備に必要な情報を待っています。",
					complete: false,
				};
			const report = reports(db, link.projectId).find(
				(row) =>
					row.requestId === request.id && row.versionId === request.versionId,
			);
			const verified =
				report?.status === "completed" &&
				reportConditions(db, report.id).every(({ confirmed }) => confirmed);
			if (verified)
				return {
					text: "開発案件の現行版で成果条件を検証しました。",
					complete: true,
				};
			if (report)
				return {
					text: "開発案件から報告が届きました。未確認の成果条件があります。",
					complete: false,
				};
			if (rows.executionAccepted(db, request))
				return {
					text: "開発案件で実装・検証を進めています。",
					complete: false,
				};
			return {
				text: describePreparation(
					progress,
					request.presentationId
						? "実装計画を提示し、了承を待っています。"
						: null,
				),
				complete:
					(progress.goal === "plan" && !!request.presentationId) ||
					(progress.goal === "prepare" &&
						progress.status === "completed" &&
						progress.reason === "requested"),
			};
		},
	};
}

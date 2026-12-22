import type { Database } from "bun:sqlite";
import {
	formatResourceUri,
	type ConversationResourcesResponse,
	type ResourceAdapter,
} from "../resources/contracts";
import type { ProjectStore } from "./ports";
import { requestState } from "./repository/sources";
import { preparationTables } from "./repository/preparation";
import type { PreparationDocument } from "./preparation";
import {
	PROJECT_DOCUMENT_KIND,
	PROJECT_DOCUMENT_ADAPTER,
	projectDocumentTarget,
	type DocumentKind,
	type ProjectDocument,
	type ProjectPlan,
} from "./contracts";

type Source = {
	id: string;
	projectId: string;
	requestId: string;
	versionId: string | null;
	currentVersionId: string | null;
	currentPreparationId?: string;
	createdAt: string;
	status?: "completed" | "remaining";
};

function documentLabel(kind: DocumentKind, status?: Source["status"]) {
	if (kind === "preparation") return "事前調査・設計";
	return kind === "plan"
		? "設計・実装計画書"
		: status === "completed"
			? "完了報告"
			: "作業報告と残件";
}

function metadata(
	db: Database,
	owner: string,
	target: string,
): (Source & { kind: DocumentKind }) | null {
	const separator = target.indexOf("-");
	const kind = target.slice(0, separator);
	const id = target.slice(separator + 1);
	if (separator < 0 || !id) return null;
	if (kind === "preparation") {
		if (!preparationTables(db)) return null;
		const row = db
			.query<Source, [string, string]>(
				`SELECT d.id,d.project_id AS projectId,d.request_id AS requestId,d.created_at AS createdAt,
			j.version_id AS versionId,r.version_id AS currentVersionId,
			(SELECT newest.id FROM project_preparations newest
			 WHERE newest.project_id=d.project_id AND newest.request_id=d.request_id
			 ORDER BY newest.created_at DESC, newest.rowid DESC LIMIT 1) AS currentPreparationId
			FROM project_preparations d
			JOIN project_plan_jobs j ON j.id=d.id JOIN projects p ON p.id=d.project_id
			JOIN project_requests r ON r.project_id=d.project_id AND r.id=d.request_id WHERE p.owner=? AND d.id=?`,
			)
			.get(owner, id);
		return row ? { ...row, kind } : null;
	}
	if (kind !== "plan" && kind !== "report") return null;
	const [row, duplicate] = db
		.query<Source, [string, string]>(
			kind === "plan"
				? `SELECT v.id, v.project_id AS projectId, v.request_id AS requestId,
					v.id AS versionId, r.version_id AS currentVersionId,
					COALESCE((SELECT MIN(m.created_at) FROM project_message_documents d
						JOIN project_messages m ON m.id=d.message_id
						WHERE d.project_id=v.project_id AND d.version_id=v.id), p.updated_at) AS createdAt
				FROM project_document_versions v JOIN projects p ON p.id=v.project_id
				JOIN project_requests r ON r.project_id=v.project_id AND r.id=v.request_id
				WHERE p.owner=? AND v.id=? LIMIT 2`
				: `SELECT d.id, d.project_id AS projectId, d.request_id AS requestId,
					d.version_id AS versionId, r.version_id AS currentVersionId,
					d.created_at AS createdAt, d.status
				FROM project_reports d JOIN projects p ON p.id=d.project_id
				JOIN project_requests r ON r.project_id=d.project_id AND r.id=d.request_id
				WHERE p.owner=? AND d.id=?`,
		)
		.all(owner, id);
	return row && !duplicate ? { ...row, kind } : null;
}

export function projectDocumentSource(
	db: Database,
	owner: string,
	target: string,
) {
	const source = metadata(db, owner, target);
	if (!source) return null;
	const { projectId, requestId, versionId } = source;
	const request = requestState(db, projectId, requestId);
	const current =
		source.kind === "preparation"
			? source.currentPreparationId === source.id
			: source.currentVersionId === versionId;
	const state: ProjectDocument["state"] =
		request === "current" && !current ? "superseded" : request;
	return { ...source, state };
}

export function projectDocumentInTransaction(
	db: Database,
	owner: string,
	target: string,
): ProjectDocument | null {
	const source = projectDocumentSource(db, owner, target);
	if (!source) return null;
	const { projectId, id, kind, status, state } = source;
	const preparation = (ref: string) => {
		const row = db
			.query<{ document: string }, [string, string]>(
				"SELECT document FROM project_preparations WHERE project_id=? AND id=?",
			)
			.get(projectId, ref);
		return row ? (JSON.parse(row.document) as PreparationDocument) : undefined;
	};
	if (kind === "preparation") {
		const body = preparation(id);
		return body ? { kind, state, preparation: body } : null;
	}
	if (kind === "plan") {
		const row = db
			.query<{ document: string }, [string, string]>(
				"SELECT document FROM project_document_versions WHERE project_id=? AND id=?",
			)
			.get(projectId, id)!;
		const plan = JSON.parse(row.document) as ProjectPlan;
		return {
			kind,
			state,
			plan,
			...(plan.preparation && {
				preparation: preparation(plan.preparation.id),
			}),
		};
	}
	const row = db
		.query<{ body: string }, [string, string]>(
			"SELECT body FROM project_reports WHERE project_id=? AND id=?",
		)
		.get(projectId, id)!;
	return { kind, state, title: documentLabel(kind, status), body: row.body };
}

function links(db: Database, owner: string, conversationId: string) {
	return db
		.query<
			{
				messageId: string;
				documentId: string;
				kind: DocumentKind;
				status: Source["status"];
			},
			[string, string]
		>(
			`
		WITH owned AS (SELECT id FROM projects WHERE owner=?),
		     scope(id) AS (VALUES (?)),
		     inherited AS (
			SELECT m.project_id AS projectId, m.id AS messageId, prior.id AS requestId,
				prior.version_id AS versionId
			FROM project_requests current JOIN owned p ON p.id=current.project_id
			JOIN project_requests prior ON prior.project_id=p.id AND prior.id=current.previous_id
			JOIN project_intake prior_input ON prior_input.id=prior.input_id AND prior_input.project_id=p.id
			JOIN project_intake i ON i.id=current.input_id AND i.project_id=p.id
			JOIN project_messages m ON m.id=i.message_id
			WHERE m.conversation_id=(SELECT id FROM scope)
				AND prior_input.conversation_id<>m.conversation_id AND prior.version_id IS NOT NULL
				AND NOT EXISTS (SELECT 1 FROM project_request_controls c WHERE
					c.project_id=p.id AND c.request_id=prior.id AND c.state='withdrawn')
		)
		SELECT d.message_id AS messageId,
			d.version_id AS documentId, 'plan' AS kind, NULL AS status
		FROM project_message_documents d JOIN owned p ON p.id=d.project_id
		JOIN project_messages m ON m.id=d.message_id WHERE m.conversation_id=(SELECT id FROM scope)
		UNION ALL
		SELECT r.id, r.id, 'report', r.status FROM project_reports r
		JOIN owned p ON p.id=r.project_id WHERE r.conversation_id=(SELECT id FROM scope)
		UNION ALL
		SELECT messageId, versionId, 'plan', NULL FROM inherited
		UNION ALL
		SELECT i.messageId, r.id, 'report', r.status FROM inherited i
		JOIN project_reports r ON r.project_id=i.projectId AND r.request_id=i.requestId
			AND r.version_id=i.versionId
	`,
		)
		.all(owner, conversationId);
}

export function conversationProjectDocuments(
	store: ProjectStore,
	owner: string,
	conversationId: string,
): ConversationResourcesResponse {
	return store.read((db) => {
		const resources = new Map<
			string,
			ConversationResourcesResponse["resources"][number]
		>();
		const byMessage = new Map<string, string[]>();
		const preparationLinks = preparationTables(db)
			? db
					.query<
						{
							messageId: string;
							documentId: string;
							kind: "preparation";
							status: undefined;
						},
						[string, string]
					>(
						`SELECT d.message_id AS messageId,d.id AS documentId,'preparation' AS kind FROM project_preparations d
				JOIN projects p ON p.id=d.project_id JOIN project_messages m ON m.id=d.message_id
				WHERE p.owner=? AND m.conversation_id=?`,
					)
					.all(owner, conversationId)
			: [];
		for (const link of [
			...links(db, owner, conversationId),
			...preparationLinks,
		]) {
			const ref = projectDocumentTarget(link.kind, link.documentId);
			const uri = formatResourceUri(PROJECT_DOCUMENT_KIND, ref);
			resources.set(uri, {
				ref,
				uri,
				kind: PROJECT_DOCUMENT_KIND,
				kindLabel: "案件文書",
				label: documentLabel(link.kind, link.status),
				actions: ["open"],
				forgotten: false,
			});
			const uris = byMessage.get(link.messageId) ?? [];
			if (!uris.includes(uri)) uris.push(uri);
			byMessage.set(link.messageId, uris);
		}
		return {
			resources: [...resources.values()],
			messages: [...byMessage].map(([messageId, uris]) => ({
				messageId,
				uris,
			})),
		};
	});
}

export function createProjectDocumentResource(
	owner: string,
	transactions: Pick<
		NonNullable<import("./ports").Options["transactions"]>,
		"read"
	>,
): ResourceAdapter {
	return {
		kind: PROJECT_DOCUMENT_KIND,
		fromResultInTransaction: () => [],
		getInTransaction(db, target) {
			const source = transactions.read(db, (tx) => metadata(tx, owner, target));
			if (!source) return null;
			return {
				uri: formatResourceUri(PROJECT_DOCUMENT_KIND, target),
				kind: PROJECT_DOCUMENT_KIND,
				label: documentLabel(source.kind, source.status),
				createdAt: source.createdAt,
				adapterRef: PROJECT_DOCUMENT_ADAPTER,
				targetRef: target,
				actions: ["open"],
			};
		},
		search: async () => [],
		read: async () => {
			throw new Error("action_not_allowed");
		},
	};
}

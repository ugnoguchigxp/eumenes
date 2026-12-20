import type { Database } from "bun:sqlite";
import type { ProjectRequest, RequirementsPending } from "../contracts";

export function requirementsQuestionId(
	db: Database,
	projectId: string,
	requestId: string,
) {
	return (
		db
			.query<{ id: string | null }, [string, string]>(
				"SELECT requirements_question_id AS id FROM project_requests WHERE project_id=? AND id=?",
			)
			.get(projectId, requestId)?.id ?? null
	);
}

export function setRequirementsQuestion(
	db: Database,
	request: ProjectRequest,
	id: string | null,
) {
	db.run(
		"UPDATE project_requests SET requirements_question_id=? WHERE project_id=? AND id=?",
		[id, request.projectId, request.id],
	);
}

export function pendingRequirements(db: Database, owner: string) {
	return db
		.query<RequirementsPending, [string]>(
			`SELECT p.id AS projectId, p.title, r.id AS requestId, f.folder_id AS folderId
			 FROM project_requests r JOIN projects p ON p.id=r.project_id
			 LEFT JOIN project_request_folders f ON f.project_id=r.project_id AND f.request_id=r.id
			 WHERE p.owner=? AND r.requirements_question_id IS NOT NULL AND NOT EXISTS (
				SELECT 1 FROM project_request_controls c WHERE c.project_id=r.project_id AND c.request_id=r.id
			 ) ORDER BY p.updated_at DESC, r.rowid DESC`,
		)
		.all(owner);
}

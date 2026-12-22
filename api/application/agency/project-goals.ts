import type { Database } from "bun:sqlite";
import type { GoalProgress, GoalStore } from "eumenes-agency/agenda/runtime";
import { CONVERSATION_DEFAULT_PRINCIPAL as owner } from "../../domains/conversation";
import type { ConversationService } from "../../domains/conversation";
import { PRINCIPAL, PROFILE_SCOPE } from "../../domains/memory/contracts";
import type {
	ConsultationOrigin,
	ProjectGoalVersion,
	Projects,
} from "../../domains/projects";
import type { ProjectGoalHost } from "../projects/consultation-gate";
import { goalDigest } from "./goal-progress-context";

const access = { principal: PRINCIPAL, scopeKeys: [PROFILE_SCOPE] };
const goalRevision = (row: GoalProgress) => ({
	goalId: row.goalId,
	revision: row.goalRevision,
});

export type ProjectGoalProjection = {
	status(
		db: Database,
		row: GoalProgress,
	): ReturnType<Projects["goalLinks"]["status"]>;
	source(db: Database, conversationId: string, ref: string): boolean;
};

export function createProjectGoalCoordination({
	goals,
	projects,
	conversation,
	blocked,
}: {
	goals: GoalStore;
	projects: Projects["goalLinks"];
	conversation: Pick<ConversationService, "sourceInTransaction">;
	blocked(db: Database, id: string): boolean;
}): ProjectGoalHost & ProjectGoalProjection {
	function source(db: Database, conversationId: string, ref: string) {
		if (blocked(db, ref)) return false;
		const ordinary = conversation.sourceInTransaction(db, ref);
		return ordinary.state === "available"
			? ordinary.message.role === "user" &&
					ordinary.message.conversationId === conversationId
			: !!projects.source(db, owner, conversationId, ref);
	}
	function status(db: Database, row: GoalProgress) {
		return projects.status(db, owner, goalRevision(row));
	}
	function currentRow(db: Database, { goalId, revision }: ProjectGoalVersion) {
		const row = goals.activeProgressInTransaction(db, access, {
			principal: access.principal,
			goalId,
			goalRevision: revision,
		});
		return row?.deliveryConversationId &&
			row.state.sourceRef &&
			source(db, row.deliveryConversationId, row.state.sourceRef)
			? row
			: null;
	}
	function eligible(db: Database, o: ConsultationOrigin) {
		return goals.listInTransaction(db, access).flatMap(({ goal, slot }) => {
			if (!goal) return [];
			const row = currentRow(db, goal);
			if (!row || row.deliveryConversationId !== o.conversationId) return [];
			const other =
				!status(db, row) &&
				(row.currentWorkId ||
					["dispatch", "observing", "verifying"].includes(row.phase) ||
					goals
						.goalAttemptsInTransaction(db, access, row)
						.some(
							({ outcome }) => outcome === "reserved" || outcome === "running",
						));
			return [
				{
					ref:
						"goal-" +
						goalDigest([o.intakeId, o.conversationId, goalRevision(row)]),
					version: goalRevision(row),
					text: goal.desiredState,
					slot,
					...(other && { busy: true as const }),
				},
			];
		});
	}
	return {
		source,
		status,
		current: (db, version) => !!currentRow(db, version),
		goals: (db, o) =>
			eligible(db, o).map(({ version: _version, ...goal }) => goal),
		bind(db, o, message, selection) {
			const user = projects.source(db, o.owner, o.conversationId, message.id);
			if (
				!user ||
				blocked(db, message.id) ||
				user.requestId !== message.requestId ||
				!user.text.includes(selection.evidence)
			)
				throw new Error("goal_source_not_current");
			if (selection.kind === "link") {
				const picked = eligible(db, o).find(({ ref }) => ref === selection.ref);
				if (!picked || picked.busy) throw new Error("project_goal_unavailable");
				return { version: picked.version, text: picked.text };
			}
			if (!user.text.includes(selection.goal))
				throw new Error("goal_source_not_current");
			const goal = goals.registerInTransaction(
				db,
				access,
				null,
				{
					scopeKey: PROFILE_SCOPE,
					source: { namespace: "projects", kind: "message", id: message.id },
					sourceMessageIds: [message.id],
					operationKey: "project:" + o.intakeId,
					desiredState: selection.goal,
					priority: 50,
				},
				{
					mode: "goal",
					sourceRef: message.id,
					deliveryConversationId: o.conversationId,
					startedAt: Date.now(),
				},
			);
			return { version: { goalId: goal.id, revision: goal.revision } };
		},
	};
}

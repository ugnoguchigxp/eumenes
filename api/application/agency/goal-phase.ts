import type { GoalProgress } from "eumenes-agency/agenda/runtime";

/** Nothing more is done for a goal in one of these phases. */
export const goalTerminal = (row: GoalProgress) =>
	row.phase === "completed" ||
	row.phase === "withdrawn" ||
	row.phase === "superseded";

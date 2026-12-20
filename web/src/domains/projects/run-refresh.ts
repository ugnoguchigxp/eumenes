import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
type ProjectReceipt = {
	id: string;
	projectIntake?: boolean;
	status: string;
	revision: number;
	updatedAt: string;
};

/** A new plan invalidates the previously issued screen before the next poll. */
export function useProjectRunRefresh(
	identity: string,
	runs?: readonly ProjectReceipt[],
) {
	const cache = useQueryClient();
	const last = runs?.findLast(
		(r) => r.projectIntake && r.status !== "queued" && r.status !== "running",
	);
	const revision =
		last &&
		JSON.stringify([last.id, last.status, last.revision, last.updatedAt]);
	useEffect(() => {
		if (!revision) return;
		for (const key of [
			"projects-workspace",
			"projects-detail",
			"projects-consultations",
		]) {
			void cache.invalidateQueries({ queryKey: [key, identity] });
		}
	}, [cache, identity, revision]);
}

import { sha256Hex } from "../../infrastructure/digest";
import {
	memoryReviewMigration,
	reviewApplicabilityMigration,
	reviewProtectionMigration,
} from "../../domains/memory";
import { memoryReviewUnitMigration } from "../../domains/steward";
import { createMemoryReviewAssembly } from "./memory-review";

/** Migrations added to the Steward fixture's reduced catalog. */
export const reviewTrialMigrations = [
	memoryReviewMigration,
	reviewApplicabilityMigration,
	reviewProtectionMigration,
	memoryReviewUnitMigration,
];
export function createReviewTrial(
	deps: Parameters<typeof createMemoryReviewAssembly>[0],
	connection: () => string | null,
) {
	const ids = [...new Set(deps.conversationIds)].sort();
	const route = () => {
		const epoch = deps.route();
		return epoch && ids.length
			? sha256Hex(JSON.stringify([connection(), epoch, ids]))
			: null;
	};
	return createMemoryReviewAssembly({ ...deps, conversationIds: ids, route });
}

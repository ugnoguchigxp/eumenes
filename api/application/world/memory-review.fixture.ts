import { sha256Hex } from "../../infrastructure/digest";
import {
	createMemoryReview,
	memoryReviewMigration,
	reviewApplicabilityMigration,
	resetMemoryReview,
} from "../../domains/memory";
import { memoryReviewUnitMigration } from "../../domains/steward";

/** Explicit additions to the isolated store and Memory options only.
 * Supply the saved curation connection key and a stage epoch (null while disabled).
 * Install before journal recovery. The normal server uses none of these additions. */
export const reviewTrialMigrations = [
	memoryReviewMigration,
	reviewApplicabilityMigration,
	memoryReviewUnitMigration,
];
export const reviewTrialRecovery = { onFeedResync: resetMemoryReview };
export function createReviewTrial(
	deps: Parameters<typeof createMemoryReview>[0],
	connection: () => string | null,
) {
	const ids = [...new Set(deps.conversationIds)].sort();
	const route = () => {
		const epoch = deps.route();
		return epoch && ids.length
			? sha256Hex(JSON.stringify([connection(), epoch, ids]))
			: null;
	};
	const review = createMemoryReview({ ...deps, conversationIds: ids, route });
	return {
		review,
		localMemoryReview() {
			const key = route();
			return key ? { review, route: key } : null;
		},
	};
}

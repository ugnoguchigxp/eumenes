import { createMemoryReview } from "../../domains/memory";

/** Connect the same versioned review to Steward and to the memory read surfaces. */
export function createMemoryReviewAssembly(
	deps: Parameters<typeof createMemoryReview>[0],
) {
	const review = createMemoryReview(deps);
	deps.memory.review.attach(review);
	return {
		review,
		localMemoryReview() {
			const route = deps.route();
			return route ? { review, route } : null;
		},
	};
}

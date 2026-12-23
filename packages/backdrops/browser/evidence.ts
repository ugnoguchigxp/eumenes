import { resolve } from "node:path";

/** Pictures stay out of the repository: git ignores verification-reports. */
export const evidencePath = (relative: string) =>
	resolve(
		import.meta.dirname,
		"../../../verification-reports/images",
		relative,
	);

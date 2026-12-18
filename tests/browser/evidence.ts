import { resolve } from "node:path";

/** Evidence images stay out of the repository: git ignores verification-reports. */
export function evidencePath(relative: string): string {
	return resolve("verification-reports/images", relative);
}

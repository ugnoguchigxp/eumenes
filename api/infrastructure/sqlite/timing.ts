import { getLogger } from "../logger";

const log = getLogger("sqlite");

/** Above this, an operation is slow enough to warn about; routine tens-of-ms work stays out of the warn view. */
const SLOW_OPERATION_MS = 200;

/** Diagnose synchronous stalls without retaining SQL, arguments or callback results. */
export function measureStoreStep<T>(
	phase: "read" | "snapshot" | "write" | "commit_listener",
	operation: () => T,
	location?: Error,
): T {
	const started = performance.now();
	try {
		return operation();
	} finally {
		const durationMs = performance.now() - started;
		if (durationMs >= SLOW_OPERATION_MS) {
			try {
				log.warn(
					"sqlite.slow_operation",
					{ phase, durationMs },
					location ?? new Error(),
				);
			} catch {
				// Diagnostics cannot change the result of a read or a committed write.
			}
		}
	}
}

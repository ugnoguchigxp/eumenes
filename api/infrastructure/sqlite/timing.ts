import { getLogger } from "../logger";

const log = getLogger("sqlite");

/** Above this, an operation is slow enough to warn about; routine tens-of-ms work stays out of the warn view. */
const SLOW_OPERATION_MS = 200;

function reportSlow(phase: string, durationMs: number, location?: Error) {
	if (durationMs < SLOW_OPERATION_MS) return;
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

export function recordWriterWait(queuedAt: number, location: Error) {
	reportSlow("writer_wait", performance.now() - queuedAt, location);
}

/** Diagnose synchronous stalls without retaining SQL, arguments or callback results. */
export function measureStoreStep<T>(
	phase: "read" | "snapshot" | "write" | "commit_listener" | "commit_listeners",
	operation: () => T,
	location?: Error,
): T {
	const started = performance.now();
	try {
		return operation();
	} finally {
		reportSlow(phase, performance.now() - started, location);
	}
}

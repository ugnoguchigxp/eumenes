import type { Database } from "bun:sqlite";

type Forgotten = { messageIds: readonly string[]; itemIds: readonly string[] };

/**
 * What a forget removes from the toolchain's own records, in the forget's transaction:
 * the agent executions that stood on what was forgotten.
 */
export function toolchainForgetPurge(toolchain: {
	agents: {
		executions: {
			purgeSourcesInTransaction(db: Database, input: Forgotten): void;
		};
	};
}) {
	return (db: Database, purge: Forgotten) => {
		toolchain.agents.executions.purgeSourcesInTransaction(db, purge);
	};
}

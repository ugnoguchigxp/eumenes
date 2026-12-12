import { join } from "node:path";
import { createContinuityService } from "../../domains/continuity";
import { createConversationService } from "../../domains/conversation";
import { createMemoryService } from "../../domains/memory";
import { createSettings } from "../../domains/settings";
import { loadConfig } from "../../infrastructure/config";
import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { assembleServerWorld } from "../server-world";
import type { WorldAssembly } from "./world";

/** Fresh host objects on every open. Only synthetic data in the caller's temp directory survives. */
export async function openWorldHost(dir: string, enabled: boolean) {
	const dbPath = join(dir, "db.sqlite3");
	const store = openStore(dbPath, migrations);
	let world: WorldAssembly | undefined;
	const close = async () => {
		await world?.close();
		await store.close();
	};
	try {
		const conversation = createConversationService(store, {
			requireOutbox: true,
		});
		const memoryJournalPath = join(dir, "memory-forget-journal.jsonl");
		const continuity = createContinuityService();
		const memory = createMemoryService(store, conversation, continuity, {
			journalPath: memoryJournalPath,
		});
		const settings = await createSettings(store, { dbPath, env: {} });
		async function saveEnabled(value: boolean) {
			const saved = settings.get();
			if (saved.world.enabled === value) return;
			saved.world.enabled = value;
			await settings.apply({
				requestId: crypto.randomUUID(),
				expectedRevision: saved.revision,
				settings: saved,
				keys: [],
			});
			if (settings.get().world.enabled !== value)
				throw new Error("fixture_setting_not_saved");
		}
		await saveEnabled(enabled);
		world = assembleServerWorld(loadConfig({}), {
			store,
			conversation,
			continuity,
			memory,
			// No autonomous jobs or model calls during a replay.
			steward: { kickInTransaction: () => {} },
			dbPath,
			memoryJournalPath,
		});
		const recovery = await memory.recover();
		const recovered = await world?.recover({
			feedResyncRequired: recovery.feedResyncRequired === true,
		});
		if (!recovery.healthy || recovered?.status === "closed")
			throw new Error("fixture_recovery_failed");
		return {
			store,
			world,
			conversation,
			continuity,
			memory,
			settings,
			saveEnabled,
			close,
		};
	} catch (error) {
		await close();
		throw error;
	}
}

export type WorldHost = Awaited<ReturnType<typeof openWorldHost>>;

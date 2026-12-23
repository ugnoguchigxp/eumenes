import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { Database } from "bun:sqlite";
import type { ContinuityService, PlanItem } from "../../continuity";
import type { MemoryContextDto, MemoryTendencyDto } from "../contracts";
import { listActiveTendencies, readSettings } from "../repository";
import { referenceJson } from "../../../infrastructure/reference-json";
import { profileTokens, type ContextWindowStore } from "./context-window";
import { profileItemFields, type ProfileItem } from "./profile";

/**
 * What the settings screen reads besides State: plans (L3), tendencies, and the long-term part of the
 * ContextWindow (the published profile). Every body fails closed while memory is unhealthy (an inconsistent journal may mean a
 * forgotten value is still in this database).
 */
export function createMemoryViews(deps: {
	store: SqliteStore;
	continuity: ContinuityService;
	windows: ContextWindowStore;
	healthy: () => boolean;
	visible(db: Database, items: readonly ProfileItem[]): readonly ProfileItem[];
}) {
	const { store, continuity, windows, healthy } = deps;
	return {
		/**
		 * The open plans (L3: plans, intents, open questions, decisions; also those waiting for confirmation) of a
		 * conversation, soonest date first. Those resting on an excluded source are left out. Empty while memory is unhealthy.
		 */
		plans(conversationId: string): PlanItem[] {
			if (!healthy()) return [];
			return store.read((db) =>
				continuity.plans.listInTransaction(db, { conversationId }),
			);
		},
		tendencies(): MemoryTendencyDto[] {
			if (!healthy()) return [];
			return store.read((db) =>
				listActiveTendencies(db).map(({ id, text, revision, updatedAt }) => ({
					id,
					text,
					revision,
					updatedAt,
				})),
			);
		},
		/**
		 * The ContextWindow last built for the conversation, read without building it (a read
		 * connection cannot): `version` says which build it is. null when none was built yet.
		 */
		storedContext(conversationId: string): MemoryContextDto | null {
			return store.read((db): MemoryContextDto | null => {
				if (!healthy() || !readSettings(db).enabled) return { disabled: true };
				const window = windows.storedInTransaction(db, conversationId);
				if (!window) return null;
				const items = deps.visible(db, window.profile.items);
				return {
					version: window.version,
					profile: {
						text: referenceJson(items.map(profileItemFields)),
						tokens:
							items === window.profile.items
								? window.profile.tokens
								: profileTokens(items),
					},
					newMemories: window.newMemories.length,
				};
			});
		},
	};
}

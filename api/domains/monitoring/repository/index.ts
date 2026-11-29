import type { Migration } from "../../../infrastructure/sqlite";
import type { MonitoringEvent } from "../../larm/contracts";
import { emptyLarm, type CollectedLarm } from "../contracts/larm";

/** Maximum recent LARM monitoring events retained in memory (10-minute window). */
export const LARM_EVENT_CACHE_LIMIT = 5;
const LARM_EVENT_WINDOW_MS = 600_000;

export const migrations: readonly Migration[] = [
	{
		id: "monitoring/0001-larm",
		after: ["settings/0001-init"],
		sql: `
CREATE TABLE monitoring_larm_state (id INTEGER PRIMARY KEY CHECK(id=1), source_key TEXT NOT NULL, document TEXT NOT NULL);
CREATE TABLE monitoring_larm_events (source_key TEXT NOT NULL, id TEXT NOT NULL, occurred INTEGER NOT NULL, bytes INTEGER NOT NULL, document TEXT NOT NULL, PRIMARY KEY(source_key,id));
CREATE INDEX monitoring_larm_events_time ON monitoring_larm_events(source_key,occurred);
`,
	},
	{
		id: "monitoring/0002-drop-larm-tables",
		after: ["monitoring/0001-larm"],
		sql: `
DROP TABLE IF EXISTS monitoring_larm_events;
DROP TABLE IF EXISTS monitoring_larm_state;
`,
	},
];

type CachedEvent = { id: string; occurred: number; event: MonitoringEvent };

const byOrder = (a: CachedEvent, b: CachedEvent) =>
	a.occurred - b.occurred || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Process-local memory cache for LARM monitoring state and the latest 5 events (no SQLite writes). */
export function createLarmRepository(now = Date.now) {
	let sourceKey: string | null = null;
	let savedState: CollectedLarm | null = null;
	let savedEvents: CachedEvent[] = [];

	return {
		read(key: string): CollectedLarm {
			return sourceKey === key && savedState
				? structuredClone(savedState)
				: emptyLarm(now());
		},
		async save(
			key: string,
			state: CollectedLarm,
			events: readonly MonitoringEvent[],
			current: () => void,
		) {
			current();
			const nextState = structuredClone(state);
			const byId = new Map<string, CachedEvent>();
			if (sourceKey === key) {
				for (const item of savedEvents) byId.set(item.id, item);
			}
			for (const event of events) {
				if (!byId.has(event.id)) {
					byId.set(event.id, {
						id: event.id,
						occurred: Date.parse(event.occurredAt),
						event: structuredClone(event),
					});
				}
			}
			const cutoff = now() - LARM_EVENT_WINDOW_MS;
			const active: CachedEvent[] = [];
			for (const item of byId.values()) {
				if (item.occurred < cutoff) {
					nextState.localPrunedBefore = Math.max(
						nextState.localPrunedBefore ?? 0,
						item.occurred,
					);
				} else {
					active.push(item);
				}
			}
			active.sort(byOrder);
			if (active.length > LARM_EVENT_CACHE_LIMIT) {
				const dropCount = active.length - LARM_EVENT_CACHE_LIMIT;
				for (let i = 0; i < dropCount; i++) {
					nextState.localPrunedBefore = Math.max(
						nextState.localPrunedBefore ?? 0,
						active[i]!.occurred,
					);
				}
				active.splice(0, dropCount);
			}
			sourceKey = key;
			savedState = nextState;
			savedEvents = active;
		},
		events(key: string): MonitoringEvent[] {
			if (sourceKey !== key) return [];
			const cutoff = now() - LARM_EVENT_WINDOW_MS;
			return savedEvents
				.filter((item) => item.occurred >= cutoff)
				.map((item) => structuredClone(item.event));
		},
	};
}
export type LarmRepository = ReturnType<typeof createLarmRepository>;

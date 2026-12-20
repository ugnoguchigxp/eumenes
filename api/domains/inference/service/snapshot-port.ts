import type { Database } from "bun:sqlite";
import type { Connection, Resource, Settings } from "../../settings/contracts";
import type { SettingsService } from "../../settings";
import type { LarmPort } from "../../larm";
import type { InferencePort } from "../contracts";
import type { InferenceMemoryLedger } from "./memory-ledger";

/** A provider observation applies to this saved connection revision and model. */
export function createContextWindows() {
	const observed = new Map<string, number>();
	const key = (connection: Connection, resource: Resource) =>
		JSON.stringify([connection.id, connection.epoch, resource.model]);
	return {
		record(connection: Connection, resource: Resource, value: number) {
			if (Number.isSafeInteger(value) && value > 0)
				observed.set(key(connection, resource), value);
		},
		window(connection: Connection, resource: Resource) {
			const actual = observed.get(key(connection, resource));
			return actual && resource.contextWindow
				? Math.min(actual, resource.contextWindow)
				: (actual ?? resource.contextWindow);
		},
	};
}
export type ContextWindows = ReturnType<typeof createContextWindows>;

function cloudLlm(snapshot: Settings) {
	const route = snapshot.routes.llm;
	if (route.mode !== "cloud-only" || !route.fallbackId) return null;
	const resource = snapshot.resources.find(
		(item) => item.id === route.fallbackId && item.purpose === "llm",
	);
	return resource
		? {
				resource,
				connection: snapshot.connections.find(
					(item) => item.id === resource.connectionId,
				),
			}
		: null;
}

/** Apply the saved conversation model selection to an LLM request snapshot. */
export function routeConversation(snapshot: Settings): void {
	const cloud = cloudLlm(snapshot)?.connection?.enabled === true;
	snapshot.routes.llm.mode = cloud ? "cloud-only" : "larm-only";
	snapshot.routes.llm.cloudAllowed = cloud;
}

/**
 * The model window (tokens) the LLM route of these settings gives: the saved resource's `contextWindow` on a
 * cloud-only route; on a route where LARM answers, the window of the LARM lease held now (null while none is
 * held: a claim is made only to serve a call).
 */
function routeWindow(
	snapshot: Settings,
	port: (settings: Settings) => LarmPort,
	windows: ContextWindows,
): number | null {
	const route = snapshot.routes.llm;
	if (route.mode !== "cloud-only")
		return port(snapshot).llmContextWindow?.() ?? null;
	const selected = cloudLlm(snapshot);
	if (!selected) return null;
	const { connection, resource } = selected;
	return connection
		? windows.window(connection, resource)
		: resource.contextWindow;
}

/** The settings a captured request stands on, and the model window those settings (or the saved ones) give. */
export function snapshotPort(
	ledger: InferenceMemoryLedger,
	settings: Pick<SettingsService, "get" | "inTransaction">,
	port: (settings: Settings) => LarmPort,
	windows = createContextWindows(),
): Required<
	Pick<
		InferencePort,
		| "snapshotInTransaction"
		| "llmContextWindowInTransaction"
		| "llmUsesCodexInTransaction"
		| "savedLlmContextWindow"
	>
> {
	return {
		snapshotInTransaction: settings.inTransaction,
		llmContextWindowInTransaction(db: Database, requestId: string) {
			const snapshot = ledger.getRequest(db, requestId)?.snapshot;
			return snapshot ? routeWindow(snapshot, port, windows) : null;
		},
		llmUsesCodexInTransaction(db: Database, requestId: string) {
			const snapshot = ledger.getRequest(db, requestId)?.snapshot;
			return !!snapshot && cloudLlm(snapshot)?.connection?.kind === "codex-sdk";
		},
		savedLlmContextWindow: () => routeWindow(settings.get(), port, windows),
	};
}

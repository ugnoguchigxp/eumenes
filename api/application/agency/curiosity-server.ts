import type { Database } from "bun:sqlite";
import type { GoalStore } from "eumenes-agency/agenda/runtime";
import { approvedPublicMethods, publicNoteOwner } from "./curiosity-public";
import type { WebNoteService } from "../../domains/web-note";
import { discoveryAttention } from "../../domains/dialogue";
import { PRINCIPAL } from "../../domains/memory/contracts";
import type { buildCore } from "../server-core";
import { createDiscoveryDrive } from "./curiosity-drive";
import { createAgencyLlmPort } from "./llm-port";
import { type MaterialPorts, memoryMaterials } from "./curiosity-material";
import { scheduled } from "./goal-recovery";
import { goalHasParkedWork } from "./goal-receipts";
import type { createIdleWatch } from "./registered-goals";
import type { CuriosityAvailability } from "./curiosity-input";

type ServerPorts = MaterialPorts &
	Pick<
		Awaited<ReturnType<typeof buildCore>>,
		"store" | "inference" | "settings" | "queue"
	> & {
		webNote?: Pick<WebNoteService, "discovery">;
		active(db: Database): boolean;
		goals: GoalStore;
		idle: ReturnType<typeof createIdleWatch>;
		onSpeechStart(listener: () => void): () => void;
	};
function otherWork(
	db: Database,
	goals: GoalStore,
	at: number,
): CuriosityAvailability["work"] {
	if (
		goals
			.pendingGoalReportsInTransaction(db)
			.some((r) => r.principal === PRINCIPAL)
	)
		return "report";
	for (const row of goals.progressRowsInTransaction(db)) {
		if (row.principal !== PRINCIPAL) continue;
		if (row.currentWorkId || goalHasParkedWork(db, goals, row))
			return "promised";
		if (scheduled(row) && (row.dueAtMs === null || row.dueAtMs <= at))
			return "runnable";
	}
	return "clear";
}
export function createServerCuriosity(p: ServerPorts) {
	// The optional engine must be present before connecting any listener,
	// inspecting memory or claiming even a thought slot.
	try {
		Bun.resolveSync("eumenes-curiosity/graph", import.meta.dir);
		Bun.resolveSync("eumenes-curiosity/search", import.meta.dir);
	} catch {
		return undefined;
	}
	const { store, inference, settings, idle, queue } = p;
	const llm = createAgencyLlmPort({
		store,
		inference,
		next: () => ({
			independent: true,
			localOnly: (db) =>
				settings.inTransaction(db).agency.initiative?.cloudInference !== true,
			generation: idle.generation() + 1,
			decisionId: "discovery." + crypto.randomUUID(),
		}),
	});
	return createDiscoveryDrive({
		store,
		idle,
		llm,
		now: Date.now,
		settings: (db) => settings.inTransaction(db).agency,
		experienceAllowed(db) {
			const { agency, routes } = settings.inTransaction(db);
			return (
				agency.initiative?.cloudInference === true ||
				routes.llm.mode === "larm-only" ||
				!routes.llm.cloudAllowed
			);
		},
		available(db) {
			const now = Date.now();
			const work = otherWork(db, p.goals, now);
			const conversations =
				p.active(db) || inference.foregroundBusy()
					? "foreground"
					: discoveryAttention(db, now);
			const busy = Object.values(queue.stats().resources).some(
				(r) => r.inUse > 0,
			);
			return { work, conversations, resources: busy ? "reserved" : "free" };
		},
		materials(db, at) {
			const data = memoryMaterials(db, p, at);
			if (
				!data ||
				!p.webNote ||
				settings.inTransaction(db).agency.initiative?.curiosity !== "external"
			)
				return data;
			return approvedPublicMethods(db, p.webNote.discovery, data);
		},
		...(p.webNote && {
			publicOwner: publicNoteOwner(store, p.webNote.discovery),
		}),
		subscribe(fn) {
			const activity = inference.onActivity(fn);
			const speech = p.onSpeechStart(fn);
			return () => {
				activity();
				speech();
			};
		},
	});
}

import type { Database } from "bun:sqlite";
import type { GoalStore } from "eumenes-agency/agenda/runtime";
import { approvedPublicMethods, publicNoteOwner } from "./curiosity-public";
import type { WebNoteService } from "../../domains/web-note";
import { discoveryAttention } from "../../domains/dialogue";
import type { AgendaGoalTicket } from "../../domains/dialogue/contracts/agency-always-on";
import { PRINCIPAL } from "../../domains/memory/contracts";
import type { buildCore } from "../server-core";
import { createDiscoveryDrive } from "./curiosity-drive";
import { createBackgroundAdoption } from "./background-adoption";
import { createAgencyLlmPort } from "./llm-port";
import {
	fingerprint,
	type MaterialPorts,
	memoryMaterials,
} from "./curiosity-material";
import { scheduled } from "./goal-recovery";
import { goalHasParkedWork } from "./goal-receipts";
import type { createIdleWatch } from "./registered-goals";
import { goalWaitingAt, type CuriosityAvailability } from "./curiosity-input";
import type { AgencyHostDeps } from "./host-types";
import type { WorldAssembly } from "../world/world";
import { workObservations } from "./curiosity-work";
import { createWorkWorldMaterials } from "./curiosity-world-material";

const workReflectionInstructions = [
	"採用済みの作業結果があれば、結果と以前の理解を比べ、予想外だったことやまだ説明できないことから、自分で確かめたい問いを選びます。",
	"worldTargets は作業結果に登場した World Model の対象です。手段があれば記録の値や関係を照合します。手段がまだなければ、同じ対象に結びつけて、答えを区別できる問いと必要な証拠を残します。World Model の記録内容を問う場合は対象の subject と「World Model の記録: 元の述語」の形式を使います。",
	"照合で新しい答えが得られたら、以前と比べて何が分かり、どの理解や関心を見直すかを reason に書きます。記録の鮮度や適用範囲を越えて判断しません。",
	"relations は関係と前提の参照資料です。links の条件や必要な観測から、まだ確認されていない点を選びます。evidenceRefs には observations の ref を指定し、使った関係の sourceRef があればそれも入れます。sameAs と related に入れられるのは knowledge の ref です。",
	"links の methodRefs は同じ対象・条件・期間を照合できる methods の参照です。原典の再照合が役立つときはその方法を選び、問いには方法の target をそのまま指定します。条件の充足・不成立・未確認を区別し、記録を確かめた結果だけで適用可否を決めません。",
].join("\n");

type ServerPorts = MaterialPorts &
	Pick<
		Awaited<ReturnType<typeof buildCore>>,
		"store" | "inference" | "settings" | "queue"
	> & {
		host?: AgencyHostDeps;
		world?: Pick<WorldAssembly, "service" | "claimsContext">;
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
	const waitingGoal = (db: Database, goal: AgendaGoalTicket) =>
		p.goals
			.progressRowsInTransaction(db)
			.some(
				(row) =>
					row.principal === PRINCIPAL &&
					row.goalId === goal.goalId &&
					row.goalRevision === goal.revision &&
					goalWaitingAt(row, Date.now()),
			);
	const worldMaterials = p.world && createWorkWorldMaterials(store, p.world);
	const nextIdentity = () => ({
		independent: true as const,
		localOnly: (db: Parameters<typeof settings.inTransaction>[0]) =>
			settings.inTransaction(db).agency.initiative?.cloudInference !== true,
		generation: idle.generation() + 1,
		decisionId: "discovery." + crypto.randomUUID(),
	});
	const wrapLlm = (port: ReturnType<typeof createAgencyLlmPort>) => ({
		complete: <T>(
			request: Parameters<typeof port.complete<T>>[0],
			signal: AbortSignal,
		) =>
			port.complete(
				{
					...request,
					system: request.system + "\n" + workReflectionInstructions,
				},
				signal,
			),
	});
	const llm = createAgencyLlmPort({
		store,
		inference,
		next: nextIdentity,
	});
	const drive = createDiscoveryDrive({
		store,
		idle,
		llm: wrapLlm(llm),
		beginAdoption: () => createBackgroundAdoption(inference),
		llmFor: (pending) =>
			wrapLlm(
				createAgencyLlmPort({
					pending,
					store,
					inference,
					next: nextIdentity,
				}),
			),
		now: Date.now,
		settings: (db) => settings.inTransaction(db).agency,
		embedding: {
			embed: inference.embed,
			route(db) {
				const { larm } = settings.inTransaction(db);
				return larm.baseUrl
					? fingerprint([larm.baseUrl, larm.audience, larm.profile])
					: null;
			},
		},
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
					: discoveryAttention(db, now, (goal) => waitingGoal(db, goal));
			const busy = Object.values(queue.stats().resources).some(
				(r) => r.inUse > 0,
			);
			return { work, conversations, resources: busy ? "reserved" : "free" };
		},
		materials(db, at) {
			const data = memoryMaterials(db, p, at);
			if (data && p.host) {
				const work = workObservations(db, p.host);
				data.observations.push(...work);
				worldMaterials?.(db, data, work, at);
			}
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
	return { ...drive, goalWaitingInTransaction: waitingGoal };
}

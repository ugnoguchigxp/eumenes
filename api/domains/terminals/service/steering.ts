import type { Database } from "bun:sqlite";
import type { TerminalQueueRequest, TerminalQueueView } from "../contracts";
import type { Ledger } from "./ledger";
import * as repository from "../repository";
import type { RequestRow } from "../repository";
import type { SteerHookMessage, SteerHookReply } from "./steer-hook";
import type { Runtime, Session } from "./types";

function queueStatus(row: RequestRow): TerminalQueueRequest["status"] {
	if (!row.steerTargetId) return row.steerMissed ? "steer_missed" : "queued";
	switch (row.state) {
		case "queued":
			return "steer_waiting";
		case "sending":
			return "steer_sending";
		default:
			return row.reason === "steer_unconfirmed"
				? "steer_unknown"
				: "steer_handed_over";
	}
}

function queueRequest(row: RequestRow): TerminalQueueRequest {
	return {
		id: row.id,
		task: row.task,
		text: row.prompt,
		createdAt: row.createdAt,
		selectable: row.state === "queued" && !row.steerTargetId,
		status: queueStatus(row),
	};
}

/** Steer is bound to a tracked request in the top-level turn of one direct PTY. */
export function createTerminalSteering(rt: Runtime, ledger?: Ledger) {
	const store = rt.options.store;

	function boundTarget(db: Database, session: Session | undefined) {
		const flight = session?.inflight;
		if (
			!session?.steerSupported ||
			session.status !== "running" ||
			session.closing ||
			session.stopping ||
			session.owner !== "direct" ||
			flight?.phase !== "started" ||
			!flight.promptId
		)
			return undefined;
		const row = repository.get(db, flight.id);
		return row?.state === "started" &&
			(row.origin === "conversation" || row.origin === "execution") &&
			row.conversationId &&
			row.mode === "work" &&
			row.terminalSessionId === session.id &&
			row.terminalRun === session.run &&
			row.promptId === flight.promptId
			? row
			: undefined;
	}

	function visibleTarget(db: Database, conversationId: string) {
		const session = [...rt.sessions.values()].findLast(
			(item) => item.status === "running" && item.owner === "direct",
		);
		const target = boundTarget(db, session);
		return target?.conversationId === conversationId ? target : undefined;
	}

	return {
		reserveCorrectionInTransaction(
			db: Database,
			id: string,
			targetId: string,
			conversationId: string,
		) {
			const session = [...rt.sessions.values()].find(
				(item) => item.inflight?.id === targetId,
			);
			const target = boundTarget(db, session);
			const request = repository.get(db, id);
			if (request?.steerTargetId === targetId) return;
			if (
				target?.id !== targetId ||
				target.conversationId !== conversationId ||
				request?.conversationId !== conversationId ||
				request.projectId !== target.projectId ||
				!session ||
				request.claudeSessionId !== session.claudeSessionId
			)
				return;
			if (!repository.reserveSteer(db, id, targetId, rt.nowIso()))
				throw new Error("terminal_request_conflict");
		},
		list(conversationId: string): TerminalQueueView {
			return (
				store?.read((db) => {
					const target = visibleTarget(db, conversationId);
					return {
						...(target ? { target: { id: target.id, task: target.task } } : {}),
						requests: repository
							.conversationQueue(db, conversationId)
							.map(queueRequest),
					};
				}) ?? { requests: [] }
			);
		},

		async reserve(id: string, targetId: string, conversationId: string) {
			if (!store) throw new Error("terminal_tracking_unavailable");
			const row = await store.write((db) => {
				const request = repository.get(db, id);
				if (
					request?.conversationId !== conversationId ||
					request.owner !== "direct" ||
					(request.origin !== "conversation" &&
						request.origin !== "execution") ||
					request.target !== "current" ||
					request.mode !== "work"
				)
					throw new Error("terminal_not_found");
				if (request.steerTargetId === targetId && request.state !== "cancelled")
					return request;
				const target = visibleTarget(db, conversationId);
				if (target?.id !== targetId || target.projectId !== request.projectId)
					throw new Error("terminal_steer_target_changed");
				if (!repository.reserveSteer(db, id, targetId, rt.nowIso()))
					throw new Error("terminal_request_conflict");
				return repository.get(db, id)!;
			});
			rt.changed();
			return queueRequest(row);
		},

		async hook(
			session: Session,
			message: SteerHookMessage,
		): Promise<SteerHookReply | undefined> {
			const flight = session.inflight;
			const matches = () =>
				message.sessionId === session.hookSessionId &&
				flight === session.inflight &&
				message.promptId === flight?.promptId &&
				Date.now() < message.expiresAt;
			if (!store || !flight || !matches()) return undefined;
			const targetId = flight.id;
			// A read avoids a writer commit on every idle tool batch.
			if (
				!store.read((db) => repository.hasSteerWork(db, targetId, message.kind))
			)
				return undefined;
			const result = await store.write((db) => {
				const target = matches() && boundTarget(db, session);
				if (!target || target.id !== targetId) return undefined;
				const at = rt.nowIso();
				if (message.kind === "received") {
					const ok = repository.acknowledgeSteer(
						db,
						message.requestId,
						target.id,
						message.batchId,
						at,
					);
					if (ok && ledger) {
						const steerRow = repository.get(db, message.requestId);
						ledger.recordEventIn(db, {
							id: `steer:${message.requestId}:acknowledged`,
							conversationId:
								steerRow?.conversationId ?? session.conversationId ?? null,
							terminalSessionId: session.id,
							terminalRun: session.run,
							kind: "steered",
							source: "queued_steer",
							attemptId: target.id,
							steerRequestId: message.requestId,
							promptId: message.promptId ?? null,
							summary: steerRow?.prompt ?? null,
							createdAt: at,
						});
					}
					return ok ? true : undefined;
				}
				const row = repository.claimSteer(db, target.id, message.batchId, at);
				return row ? { requestId: row.id, text: row.prompt } : undefined;
			});
			if (result) rt.changed();
			return result === true ? undefined : result;
		},
	};
}

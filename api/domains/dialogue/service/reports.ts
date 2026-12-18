import type { Database } from "bun:sqlite";
import { ackReport, reportStatus } from "../repository/reports";
import type { ReportReceipt } from "../contracts/report";
import type { DialogueDeps } from "./context";

export function reportAllowed(
	deps: DialogueDeps,
	db: Database,
	conversationId: string,
	messageId: string,
) {
	const origin = deps.conversation.messageInTransaction(db, messageId);
	return (
		origin?.message.role === "assistant" &&
		origin.message.conversationId === conversationId &&
		!deps.memory?.isBlockedInTransaction?.(db, messageId)
	);
}

export function createReportService(deps: DialogueDeps) {
	return {
		reportStatus: (
			conversationId: string,
			messageId: string,
			destination: string,
		) =>
			deps.store.read((db) =>
				reportAllowed(deps, db, conversationId, messageId)
					? reportStatus(db, conversationId, messageId, destination)
					: null,
			),
		ackReport: (conversationId: string, receipt: ReportReceipt) =>
			deps.store.write((db) =>
				reportAllowed(deps, db, conversationId, receipt.messageId)
					? ackReport(db, conversationId, receipt)
					: null,
			),
	};
}

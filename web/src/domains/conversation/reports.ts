import type { EumenesClient } from "../../../../client";
type ReportReceipt = Parameters<EumenesClient["ackReport"]>[1];

const pending = new Map<string, Promise<boolean>>();
let destination: string | undefined;
function currentDestination() {
	if (destination) return destination;
	try {
		const key = "eumenes.report.destination";
		const id = sessionStorage.getItem(key) ?? crypto.randomUUID();
		sessionStorage.setItem(key, id);
		return (destination = id);
	} catch {
		return undefined;
	}
}

/** Sync an already rendered message. No transcript, retry loop or playback is requested. */
export function confirmReport(
	client: Pick<EumenesClient, "reportStatus" | "ackReport"> | undefined,
	conversationId: string,
	messageId: string,
	event: ReportReceipt["event"],
	position = 0,
) {
	if (!client?.reportStatus || !client.ackReport) return;
	const dest = currentDestination();
	if (!dest) return;
	const key = JSON.stringify([conversationId, messageId, dest]);
	const chain = (pending.get(key) ?? Promise.resolve())
		.then(async () => {
			const prior = await client.reportStatus(conversationId, messageId, dest);
			if (!prior) return false;
			if (event === "displayed" ? prior.displayed : prior.audio === "ended")
				return true;
			const ack = await client.ackReport(conversationId, {
				messageId,
				destination: dest,
				seq: prior.seq + 1,
				event,
				position,
			});
			return (
				!!ack && (event === "displayed" ? ack.displayed : ack.audio === event)
			);
		})
		.catch(() => false)
		.finally(() => {
			if (pending.get(key) === chain) pending.delete(key);
		});
	pending.set(key, chain);
	return chain;
}

import { getLogger } from "../../../infrastructure/logger";
import type {
	TerminalHostClient,
	TerminalHostEvent,
	SessionSnapshot,
} from "./host-protocol";
import type { SteerHookReply } from "./steer-hook";

const log = getLogger("terminals");

/** Each event remains at the launcher until the API has applied it and saved its session. */
export function connectTerminalHostEvents(
	host: TerminalHostClient,
	apply: (event: TerminalHostEvent) => Promise<
		| {
				snapshot?: SessionSnapshot;
				steer?: SteerHookReply;
		  }
		| undefined
	>,
) {
	const controller = new AbortController();
	let processing: Promise<void> | undefined;
	let pendingAck:
		| { seq: number; snapshot?: SessionSnapshot; steer?: SteerHookReply }
		| undefined;

	async function receive(signal?: AbortSignal) {
		const batch = await host.events(signal);
		for (const event of batch) {
			if (signal?.aborted) break;
			if (pendingAck?.seq !== event.seq)
				pendingAck = { seq: event.seq, ...(await apply(event)) };
			await host.ack(event.seq, pendingAck.snapshot, pendingAck.steer);
			pendingAck = undefined;
		}
		return batch.length;
	}
	return {
		async recover() {
			while (await receive()) {}
		},
		start() {
			processing ??= (async () => {
				let unavailable = false;
				while (!controller.signal.aborted) {
					try {
						await receive(controller.signal);
						unavailable = false;
					} catch {
						if (controller.signal.aborted) return;
						if (!unavailable)
							log.warn("terminals.host_disconnected", {
								reason: "host_event_read_failed",
							});
						unavailable = true;
						await Bun.sleep(250);
					}
				}
			})();
		},
		async close() {
			controller.abort();
			await processing;
		},
	};
}

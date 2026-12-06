import { readBounded } from "../../../infrastructure/bounded-read";
import { waitForShared } from "../../../infrastructure/wait-for-shared";
import type { TerminalHostEvent } from "./host-protocol";
import {
	STEER_HOOK_BODY_LIMIT,
	STEER_HOOK_WINDOW_MS,
	steerHookMessageSchema,
	type SteerHookMessage,
	type SteerHookReply,
} from "./steer-hook";

const empty = () => new Response(null, { status: 204 });

/** A synchronous hook can use the normal event channel for a bounded reply from the API. */
export function relayHostedSteers(
	events: TerminalHostEvent[],
	limit: number,
	publish: (id: string, run: number, message: SteerHookMessage) => number,
) {
	const replies = new Map<
		number,
		(reply: SteerHookReply | undefined) => void
	>();
	return {
		received: (seq: number, reply?: SteerHookReply) =>
			replies.get(seq)?.(reply),
		async forward(
			request: Request,
			id: string,
			run: number,
			isCurrent: () => boolean,
		) {
			const bytes = await readBounded(request.body, {
				limit: STEER_HOOK_BODY_LIMIT,
				signal: request.signal,
				missing: "terminal_invalid_input",
				tooLarge: "terminal_hook_too_large",
			});
			const parsed = steerHookMessageSchema.safeParse(
				JSON.parse(new TextDecoder().decode(bytes)),
			);
			if (!parsed.success || !isCurrent() || events.length >= limit)
				return empty();
			const message = parsed.data;
			const remaining = Math.min(
				STEER_HOOK_WINDOW_MS,
				message.expiresAt - Date.now(),
			);
			if (remaining <= 0) return empty();
			const seq = publish(id, run, message);
			if (message.kind === "received") return empty();
			const reply = Promise.withResolvers<SteerHookReply | undefined>();
			replies.set(seq, reply.resolve);
			const signal = AbortSignal.any([
				request.signal,
				AbortSignal.timeout(remaining),
			]);
			try {
				const result = await waitForShared(reply.promise, signal);
				return result ? Response.json(result) : empty();
			} catch {
				return empty();
			} finally {
				replies.delete(seq);
				const index = events.findIndex((event) => event.seq === seq);
				if (index >= 0) events.splice(index, 1);
			}
		},
	};
}

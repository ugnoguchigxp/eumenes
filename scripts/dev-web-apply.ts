import { waitForShared } from "../api/infrastructure/wait-for-shared";

export const WEB_BUILD_LIMIT_MS = 60_000;
export const DEV_API_LISTENING = "eumenes:api-listening";

type WebStartup = {
	type: "eumenes:web-startup";
	ready: boolean;
};
type WebApply = { type: "prepare" | "publish" | "discard"; id: string };
type WebReply = { id: string; phase: "prepared" | "published"; error?: string };

export type PreparedWebBuild = { publish(): void; discard(): void };

/** A build can finish late, but only a matching publish request can serve it. */
export function serveWebApply(
	startup: Promise<boolean>,
	prepare?: (signal: AbortSignal) => Promise<PreparedWebBuild>,
	send = (reply: WebStartup | WebReply) => {
		if (process.connected) process.send?.(reply, () => {});
	},
) {
	let active:
		| { id: string; cancel: AbortController; build?: PreparedWebBuild }
		| undefined;
	function discard() {
		const previous = active;
		active = undefined;
		previous?.cancel.abort();
		previous?.build?.discard();
	}
	void startup.then((ready) => send({ type: "eumenes:web-startup", ready }));
	return {
		discard,
		receive(message: unknown) {
			const { type, id } = (message ?? {}) as Partial<WebApply>;
			if (typeof id !== "string") return;
			if (type === "prepare") {
				if (!prepare) {
					send({ id, phase: "prepared", error: "Web uses a prebuilt page." });
					return;
				}
				discard();
				const attempt: NonNullable<typeof active> = {
					id,
					cancel: new AbortController(),
				};
				active = attempt;
				void prepare(attempt.cancel.signal).then(
					(build) => {
						if (active !== attempt) return build.discard();
						attempt.build = build;
						send({ id, phase: "prepared" });
					},
					(error: unknown) => {
						if (active !== attempt) return;
						active = undefined;
						send({
							id,
							phase: "prepared",
							error: error instanceof Error ? error.message : String(error),
						});
					},
				);
			} else if (type === "discard" && active?.id === id) {
				discard();
			} else if (type === "publish") {
				const build = active?.id === id ? active.build : undefined;
				if (!build) {
					send({
						id,
						phase: "published",
						error: "The prepared page was lost.",
					});
					return;
				}
				active = undefined;
				build.publish();
				send({ id, phase: "published" });
			}
		},
	};
}

export function createWebApply() {
	const startup = Promise.withResolvers<WebStartup>();
	let pending:
		| { id: string; phase: WebReply["phase"]; resolve(reply: WebReply): void }
		| undefined;
	return {
		startup: startup.promise,
		receive(message: unknown) {
			const boot = message as Partial<WebStartup> | null;
			if (
				boot?.type === "eumenes:web-startup" &&
				typeof boot.ready === "boolean"
			)
				startup.resolve(boot as WebStartup);
			const reply = message as WebReply | null;
			if (pending && reply?.id === pending.id && reply.phase === pending.phase)
				pending.resolve(reply);
		},
		async refresh(
			send: (message: WebApply) => void,
			buildSignal: AbortSignal,
			lifetime: AbortSignal,
			beforePublish: () => void = () => {},
		) {
			buildSignal.throwIfAborted();
			const id = crypto.randomUUID();
			const prepared = Promise.withResolvers<WebReply>();
			let publishing = false;
			pending = { id, phase: "prepared", resolve: prepared.resolve };
			try {
				send({ type: "prepare", id });
				const ready = await waitForShared(prepared.promise, buildSignal);
				if (ready.error !== undefined)
					throw new Error(`The screen could not be built.\n${ready.error}`);
				beforePublish();
				buildSignal.throwIfAborted();
				const published = Promise.withResolvers<WebReply>();
				pending = { id, phase: "published", resolve: published.resolve };
				send({ type: "publish", id });
				publishing = true;
				// After authorizing publication the build deadline cannot undo it.
				const result = await waitForShared(published.promise, lifetime);
				if (result.error !== undefined) throw new Error(result.error);
			} finally {
				pending = undefined;
				if (!publishing && !lifetime.aborted) send({ type: "discard", id });
			}
		},
	};
}

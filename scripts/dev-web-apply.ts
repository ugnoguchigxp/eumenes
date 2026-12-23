import { waitForShared } from "../api/infrastructure/wait-for-shared";

const webListening = "eumenes:web-listening";
const applyWeb = "eumenes:apply-web";
type WebApply = { type: typeof applyWeb; id: string };
/** `error` says why the screen could not be built; the one before it stays. */
type WebApplied = { id: string; error?: string };

/** The Web server's side: says that it listens, and builds again for each request of the launcher. */
export function answerWebApply(rebuild: () => Promise<void>) {
	if (!process.send) return;
	const answer = (message: WebApplied | typeof webListening) => {
		if (process.connected) process.send?.(message, () => {});
	};
	process.on("message", (message: unknown) => {
		const { type, id } = (message ?? {}) as Partial<WebApply>;
		if (type !== applyWeb || typeof id !== "string") return;
		void rebuild().then(
			() => answer({ id }),
			(error: unknown) =>
				answer({
					id,
					error: error instanceof Error ? error.message : String(error),
				}),
		);
	});
	answer(webListening);
}

/** The launcher's side. */
export function createWebApply() {
	const listening = Promise.withResolvers<void>();
	let pending:
		{ id: string; resolve: (applied: WebApplied) => void } | undefined;
	return {
		listening: listening.promise,
		receive(message: unknown) {
			if (message === webListening) listening.resolve();
			const applied = message as WebApplied | null;
			if (pending && applied?.id === pending.id) pending.resolve(applied);
		},
		async refresh(send: (message: WebApply) => void, signal: AbortSignal) {
			signal.throwIfAborted();
			const id = crypto.randomUUID();
			const { promise, resolve } = Promise.withResolvers<WebApplied>();
			pending = { id, resolve };
			try {
				send({ type: applyWeb, id });
				const { error } = await waitForShared(promise, signal);
				if (error !== undefined)
					throw new Error(`The screen could not be built.\n${error}`);
			} finally {
				pending = undefined;
			}
		},
	};
}

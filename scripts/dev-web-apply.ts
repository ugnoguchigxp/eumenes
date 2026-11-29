import type { Plugin } from "vite";
import { waitForShared } from "../api/infrastructure/wait-for-shared.ts";

const webListening = "eumenes:web-listening";
const applyWeb = "eumenes:apply-web";
type WebApply = { type: typeof applyWeb; id: string };

export function devWebApplyPlugin(): Plugin {
	return {
		name: "eumenes-dev-apply",
		configureServer(server) {
			const http = server.httpServer;
			if (!process.send || !http) return;
			const onApply = (message: unknown) => {
				if (
					!http.listening ||
					!message ||
					typeof message !== "object" ||
					!("type" in message) ||
					message.type !== applyWeb ||
					!("id" in message) ||
					typeof message.id !== "string"
				)
					return;
				let ok = true;
				try {
					server.environments.client.moduleGraph.invalidateAll();
				} catch {
					ok = false;
				}
				if (process.connected) process.send?.({ id: message.id, ok }, () => {});
			};
			process.on("message", onApply);
			http.once("listening", () => {
				if (process.connected) process.send?.(webListening, () => {});
			});
			http.once("close", () => process.off("message", onApply));
		},
	};
}

export function createWebApply() {
	const listening = Promise.withResolvers<void>();
	let pending: { id: string; resolve: (ok: boolean) => void } | undefined;
	return {
		listening: listening.promise,
		receive(message: unknown) {
			if (message === webListening) listening.resolve();
			if (
				pending &&
				message &&
				typeof message === "object" &&
				"id" in message &&
				message.id === pending.id &&
				"ok" in message &&
				typeof message.ok === "boolean"
			)
				pending.resolve(message.ok);
		},
		async refresh(send: (message: WebApply) => void, signal: AbortSignal) {
			signal.throwIfAborted();
			const id = crypto.randomUUID();
			const { promise, resolve } = Promise.withResolvers<boolean>();
			pending = { id, resolve };
			try {
				send({ type: applyWeb, id });
				if (!(await waitForShared(promise, signal)))
					throw new Error("Vite could not refresh the Web module cache.");
			} finally {
				pending = undefined;
			}
		},
	};
}

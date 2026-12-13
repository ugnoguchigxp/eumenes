import {
	runSchema,
	type PublicSubmit,
} from "../api/domains/dialogue/contracts";
import { callJson, json, type Transport } from "./transport";

export function dialogueRunClient(transport: Transport) {
	return {
		submit: async (input: PublicSubmit, signal?: AbortSignal) =>
			callJson(transport, runSchema, "/api/runs", { ...json(input), signal }),
		run: async (id: string, signal?: AbortSignal) =>
			callJson(transport, runSchema, `/api/runs/${encodeURIComponent(id)}`, {
				signal,
			}),
		cancel: async (id: string) =>
			callJson(
				transport,
				runSchema,
				`/api/runs/${encodeURIComponent(id)}/cancel`,
				json({}),
			),
	};
}

export type DialogueRunClient = ReturnType<typeof dialogueRunClient>;

import { z } from "zod";
import {
	excalidrawConnectionInput,
	excalidrawConnectionSchema,
	type ExcalidrawConnectionInput,
} from "../api/domains/settings/contracts";
import { ttsVoicesSchema } from "../api/domains/larm/contracts";
import { localCurationStatusSchema } from "../api/domains/steward/contracts";
import {
	connectionModelsSchema,
	larmDetailsSchema,
	larmProfilesSchema,
	lastAcceptedSchema,
} from "../api/domains/inference/contracts";
import {
	diagnosticsSchema,
	settingsSchema,
	type ApplySettings,
} from "../api/domains/settings/contracts";
import { callJson, json, withQuery, type Transport } from "./transport";

export type { LastAccepted } from "../api/domains/inference/contracts";

const worldReviewSubjectsSchema = z.object({
	items: z.array(z.object({ id: z.string(), label: z.string() })),
});

export function settingsClient(t: Transport) {
	return {
		excalidrawConnection: async () =>
			callJson(t, excalidrawConnectionSchema, "/api/settings/excalidraw"),
		configureExcalidraw: async (input: ExcalidrawConnectionInput) =>
			callJson(
				t,
				excalidrawConnectionSchema,
				"/api/settings/excalidraw",
				json(excalidrawConnectionInput.parse(input), "PUT"),
			),
		larmVoices: async (signal?: AbortSignal) =>
			callJson(t, ttsVoicesSchema, "/api/inference/voices", { signal }),
		settings: async () => callJson(t, settingsSchema, "/api/settings"),

		applySettings: async (input: ApplySettings) =>
			callJson(t, settingsSchema, "/api/settings/apply", json(input)),
		connectionModels: async (
			connectionId: string,
			signal?: AbortSignal,
			refresh = false,
		) =>
			callJson(
				t,
				connectionModelsSchema,
				withQuery(
					`/api/inference/connections/${encodeURIComponent(connectionId)}/models`,
					{ refresh: refresh ? 1 : undefined },
				),
				{ signal },
			),
		settingsDiagnostics: async () =>
			callJson(t, diagnosticsSchema, "/api/settings/diagnostics"),
		inferenceLastAccepted: async () =>
			callJson(t, lastAcceptedSchema, "/api/inference/last-accepted"),
		larmDetails: async () =>
			callJson(t, larmDetailsSchema, "/api/inference/larm"),
		larmProfiles: async (purpose?: "curation", signal?: AbortSignal) =>
			callJson(
				t,
				larmProfilesSchema,
				withQuery("/api/inference/larm/profiles", { purpose }),
				{ signal },
			),
		localCurationStatus: async (signal?: AbortSignal) =>
			callJson(t, localCurationStatusSchema, "/api/steward/local-curation", {
				signal,
			}),
		worldReviewSubjects: async (search: string, signal?: AbortSignal) =>
			callJson(
				t,
				worldReviewSubjectsSchema,
				withQuery("/api/world/review-subjects", {
					search: search || undefined,
				}),
				{ signal },
			),
	};
}

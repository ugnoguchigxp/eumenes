import {
	excalidrawConnectionInput,
	excalidrawConnectionSchema,
	type ExcalidrawConnectionInput,
} from "../api/domains/settings/contracts";
import { ttsVoicesSchema } from "../api/domains/larm/contracts";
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
		larmVoices: async (signal?: AbortSignal, language?: "ja" | "en") =>
			callJson(
				t,
				ttsVoicesSchema,
				withQuery("/api/inference/voices", { language }),
				{ signal },
			),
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
		larmProfiles: async () =>
			callJson(t, larmProfilesSchema, "/api/inference/larm/profiles"),
	};
}

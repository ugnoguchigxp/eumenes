import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { EumenesClient } from "../../../../client";
import { queryRoots } from "../../queryKeys";
import { useSettings } from "../settings";
import {
	larmVoiceSelection,
	larmVoiceTuning,
	useLarmVoices,
} from "./larm-voice";

const newModelPrefix = "new-model:";
const larmVoicePrefix = "larm-voice:";

type Purpose = "asr" | "tts";
type Model = Awaited<
	ReturnType<EumenesClient["connectionModels"]>
>["models"][number];

/** A listed model the switcher can register without asking: supported, and any required voice or language has a default. */
function registrable(model: Model, purpose: Purpose) {
	const speech = model.speech;
	return (
		model.purpose === purpose &&
		!!speech?.supported &&
		(!speech.voiceRequired || !!speech.voiceDefault) &&
		(!speech.languageRequired || !!speech.languageDefault)
	);
}

export function useSpeechModels(client: EumenesClient) {
	const cache = useQueryClient();
	const query = useSettings(client);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const details = useQuery({
		queryKey: [queryRoots.larmDetails, client.identity],
		queryFn: () => client.larmDetails(),
		retry: 0,
		staleTime: 60_000,
	});
	const value = query.data;
	const voices = useLarmVoices(client, value?.larm);
	const catalog = voices.data;
	const larmVoice = larmVoiceSelection(catalog, value?.larm);
	const localTtsOptions =
		catalog?.voices.map((voice) => ({
			id: larmVoicePrefix + voice.id,
			label: `LARM / ${voice.display_name}`,
		})) ?? [];
	// A failed catalog request only hides the unregistered models.
	const speechConnections = (value?.connections ?? []).filter(
		(c) =>
			c.enabled &&
			(c.kind === "cloudflare-workers-ai" ||
				(c.kind === "google-cloud-tts" && !c.ttsMenu)),
	);
	const modelLists = useQueries({
		queries: speechConnections.map((c) => ({
			queryKey: [queryRoots.connectionModels, client.identity, c.id, c.epoch],
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				client.connectionModels(c.id, signal),
			retry: 0,
			staleTime: 5 * 60_000,
		})),
	});
	// Unregistered models: picking one registers it as a resource on its connection.
	const unregistered = new Map<
		string,
		{ connectionId: string; purpose: Purpose; model: Model }
	>();
	function model(purpose: Purpose) {
		const route = value?.routes[purpose];
		const provider = details.data?.providers.find((p) => p.name === purpose);
		const local = {
			id: "larm",
			label: provider ? `LARM / ${provider.model}` : "LARM",
		};
		const options =
			purpose === "asr" || !localTtsOptions.length
				? [local]
				: larmVoice.selected
					? [...localTtsOptions]
					: [local, ...localTtsOptions];
		const selected =
			route?.mode === "cloud-only"
				? (route.fallbackId ?? "")
				: purpose === "tts" && larmVoice.selected
					? larmVoicePrefix + larmVoice.selected.id
					: "larm";
		let hiddenSelection: string | undefined;
		for (const connection of value?.connections ?? []) {
			if (!connection.enabled) continue;
			if (purpose === "tts" && connection.kind === "cloudflare-workers-ai")
				continue;
			const listed =
				modelLists[speechConnections.findIndex((c) => c.id === connection.id)]
					?.data?.models ?? [];
			const registered = value!.resources.filter(
				(r) => r.purpose === purpose && r.connectionId === connection.id,
			);
			const menu = purpose === "tts" ? connection.ttsMenu : undefined;
			for (const r of registered) {
				const label = menu
					? menu[r.id]
					: (listed.find((m) => m.id === r.model)?.displayName ?? r.model);
				if (label)
					options.push({ id: r.id, label: `${connection.name} / ${label}` });
				else if (r.id === selected)
					hiddenSelection = `${connection.name} / ${r.model}`;
			}
			if (menu) continue;
			for (const m of listed) {
				if (
					!registrable(m, purpose) ||
					registered.some((r) => r.model === m.id)
				)
					continue;
				const id = `${newModelPrefix}${connection.id}:${m.id}`;
				unregistered.set(id, {
					connectionId: connection.id,
					purpose,
					model: m,
				});
				options.push({ id, label: `${connection.name} / ${m.displayName}` });
			}
		}
		return {
			options,
			selected,
			selectedLabel:
				options.find((o) => o.id === selected)?.label ?? hiddenSelection,
		};
	}
	const asr = model("asr");
	const tts = model("tts");
	async function select(purpose: Purpose, id: string) {
		if (
			!value ||
			busy ||
			!(purpose === "asr" ? asr : tts).options.some(
				(option) => option.id === id,
			)
		)
			return;
		setBusy(true);
		setError(null);
		try {
			const settings = structuredClone(value);
			const route = settings.routes[purpose];
			const voice =
				purpose === "tts"
					? catalog?.voices.find((voice) => larmVoicePrefix + voice.id === id)
					: undefined;
			if (id === "larm" || voice) {
				// Speech has no cloud fallback (a failed clause is not spoken).
				if (purpose === "tts") route.mode = "larm-only";
				else if (route.mode === "cloud-only") route.mode = "larm-preferred";
				if (voice && voice.id !== larmVoice.requested) {
					if (larmVoice.fixed) settings.larm.streamVoice = voice.id;
					else {
						Object.assign(settings.larm, larmVoiceTuning(voice, settings.larm));
						settings.larm.voice = voice.id;
					}
				}
			} else {
				const entry = unregistered.get(id);
				if (entry) {
					id = crypto.randomUUID();
					const speech = entry.model.speech!;
					settings.resources.push({
						id,
						connectionId: entry.connectionId,
						purpose: entry.purpose,
						model: entry.model.id,
						contextWindow: null,
						voice: speech.voiceDefault,
						...(speech.languageDefault
							? { language: speech.languageDefault }
							: {}),
					});
				}
				route.mode = "cloud-only";
				route.cloudAllowed = true;
				route.fallbackId = id;
			}
			const saved = await client.applySettings({
				requestId: crypto.randomUUID(),
				expectedRevision: value.revision,
				settings,
				keys: [],
			});
			cache.setQueryData([queryRoots.settings, client.identity], saved);
		} catch {
			setError("音声モデルを切り替えられませんでした");
			void cache.invalidateQueries({
				queryKey: [queryRoots.settings, client.identity],
			});
		} finally {
			setBusy(false);
		}
	}
	return {
		ready: !!value,
		busy,
		error,
		asr,
		tts,
		voiceCatalogMessage: voices.isFetching
			? "LARM の声を取得中…"
			: voices.isError
				? "LARM の声を取得できませんでした"
				: null,
		retryVoiceCatalog() {
			if (voices.isError && !voices.isFetching) void voices.refetch();
		},
		select,
	};
}

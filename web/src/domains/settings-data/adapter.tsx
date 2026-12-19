import type { ArtifactEvent, Receipt } from "@eumenes/artifact-ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { ActionBindingV1 } from "../../../../api/domains/capabilities/contracts";
import { prepareConnectionRegistration } from "../../../../api/domains/settings/contracts";
import { invalidateAllButLive, queryRoots } from "../../queryKeys";
import { useSettings } from "../settings";
import { dirtyEntries } from "../toolchain-artifacts/documents";
import { draftStoreFor, type DraftView } from "../toolchain-artifacts/drafts";
import type {
	AdapterHostContext,
	AdapterState,
	WebArtifactAdapter,
} from "../toolchain-artifacts/registry";
import { createAccess, createRuleOf, isSpeechTarget } from "./settings-rules";
import {
	applyDraft,
	buildActions,
	buildInputs,
	buildSnapshot,
	groupsFor,
	settingsMessages,
} from "./settings-screens";
import { useFieldOptions, useTargets } from "./settings-sources";
import { useModelCatalog } from "./useModelCatalog";
import { useVoiceTools } from "./useVoiceTools";
import { useLiveSettings, useLiveModelCatalog } from "./useLiveSettings";
import { useLocalCuration } from "./useLocalCuration";

const SETTINGS_ADAPTER_REF = "adapter:settings@1";
export const SETTINGS_DOCUMENT = "document:settings@1";

const emptyView: DraftView = {
	version: 0,
	entries: [],
	structural: [],
	secrets: [],
	busy: false,
	message: "",
};

function useSettingsArtifact(context: AdapterHostContext): AdapterState {
	const {
		client,
		artifact,
		drafts,
		documentFields,
		documentFieldsReady,
		catalog,
	} = context;
	const cache = useQueryClient();
	const query = useSettings(client);
	const saved = query.data;
	// A deletion saved outside the draft (a row action, another tab): the draft lets go of what named a deleted element.
	useEffect(() => {
		if (!saved) return;
		const ids = new Set([
			...saved.connections.map((c) => c.id),
			...saved.resources.map((r) => r.id),
		]);
		draftStoreFor(client.identity, SETTINGS_DOCUMENT).forgetMissing(
			(id) => ids.has(id),
			["connectionId", "resourceId"],
		);
	}, [saved, client.identity]);
	const view = drafts[SETTINGS_DOCUMENT] ?? emptyView;
	const all = documentFields[SETTINGS_DOCUMENT] ?? [];
	// The fields this screen registered (with their owner's context), in registration order.
	const own = all.filter(
		(f) => f.artifactRevisionId === context.artifactRevisionId,
	);
	const effective = saved ? applyDraft(saved, view.entries, all) : undefined;

	const speechActive = own.some(
		(f) => f.path.startsWith("$.larm.") || isSpeechTarget(f),
	);
	// A review of a pending voice change needs the catalog to name the values it compares.
	const voiceDraft = view.entries.some((entry) =>
		all.some(
			(f) => f.fieldId === entry.fieldId && f.path.startsWith("$.larm."),
		),
	);
	const { targetData, targetsOf, credentialOf } = useTargets(
		client,
		all,
		saved,
	);
	const voice = useVoiceTools({
		client,
		saved,
		effective,
		active: speechActive || voiceDraft,
		speech: {
			local:
				targetData?.localAvailable ??
				(saved ? saved.routes.tts.mode !== "cloud-only" : true),
			cloud: (targetData?.targets ?? []).map((t) => ({
				id: t.id,
				label: t.selectLabel ?? t.label,
			})),
		},
	});
	const catalogActive = artifact.sourceBindings.some(
		(s) => s.source === "settings-model-catalog",
	);
	const modelCatalog = useModelCatalog(
		client,
		saved,
		effective,
		view,
		catalogActive,
	);
	const fetchedOptions = useFieldOptions(client, all);
	const curation = useLocalCuration(
		client,
		saved,
		own.some((f) => f.path === "$.curationLarmProfile"),
	);
	const liveCatalog = useLiveModelCatalog(client, saved);
	const ruleOf = createRuleOf({
		effective,
		voice,
		fetchedOptions,
		curationProfiles: curation.options,
		reviewSubjectOptions: curation.subjectOptions,
		searchReviewSubjects: curation.searchSubjects,
		liveModels: liveCatalog.data?.models,
	});
	const access = createAccess({ saved, effective, voice, targetsOf, ruleOf });

	const dirty =
		dirtyEntries(view, all, access).length > 0 ||
		view.structural.length > 0 ||
		view.secrets.length > 0;
	const liveTools = useLiveSettings({
		catalog: liveCatalog,
		client,
		saved,
		effective,
		active: own.some((f) => f.path.startsWith("$.live.")),
		dirty,
	});
	// The saved revision and the draft version never collide as one number.
	const revision = access.revision * 1_000_000 + view.version;
	const { inputs, targetGroups } = buildInputs({
		effective,
		view,
		own,
		access,
		ruleOf,
		voice,
		speechActive,
	});
	const actions = buildActions({
		effective,
		saved,
		speechActive,
		bindings: artifact.actionBindings,
		voice,
	});
	const groups = groupsFor(
		inputs,
		effective,
		voice,
		saved,
		targetGroups,
		credentialOf,
	);
	const curationGroup = groups.find((group) => group.id === "curation");
	if (curationGroup) curationGroup.description = curation.description;
	const snapshot = buildSnapshot({
		effective,
		artifact,
		own,
		all,
		access,
		view,
		revision,
		dirty,
		inputs: liveTools.inputs(inputs),
		groups,
		actions: [...actions, ...liveTools.actions],
		catalog,
		documentFieldsReady,
	});
	if (liveTools.actions.length)
		for (const value of Object.values(snapshot))
			if (value.kind === "settings-section")
				value.description = [value.description, liveTools.describe]
					.filter(Boolean)
					.join("\n");

	if (catalogActive) snapshot["settings-model-catalog"] = modelCatalog.resource;

	const phase: AdapterState["phase"] = query.isError
		? {
				kind: "error",
				message: "設定を読み込めません。APIの接続を確認してください。",
			}
		: !effective
			? { kind: "loading" }
			: { kind: "ready" };

	async function runLocal(
		binding: ActionBindingV1,
		event: ArtifactEvent,
	): Promise<Receipt> {
		const id = String(event.values.id ?? "");
		if (binding.eventAction === "settings-action" && id.startsWith("live-"))
			return {
				status: (await liveTools.run(id)) ? "accepted" : "rejected",
				message: "",
			};
		if (binding.source === "settings-model-catalog")
			return (
				(await modelCatalog.run(id)) ?? {
					status: "rejected",
					message: "この操作は利用できません",
				}
			);
		const action = actions.find((a) => a.id === id && !a.disabled);
		if (binding.eventAction !== "settings-action" || !action)
			return { status: "rejected", message: "この操作は利用できません" };
		switch (id) {
			case "completion-sample":
				voice.notification.stop();
				if (voice.completion.playing) voice.completion.stop();
				else void voice.completion.play();
				break;
			case "notification-sample":
				voice.completion.stop();
				if (voice.notification.playing) voice.notification.stop();
				else void voice.notification.play();
				break;
			case "voice-refresh":
				voice.sample.stop();
				void voice.voices.refetch();
				break;
			case "voice-sample":
				if (voice.sample.state === "idle") void voice.sample.play();
				else voice.sample.stop();
				break;
			default:
				void voice.discover();
		}
		return { status: "accepted", message: "" };
	}

	return {
		phase,
		snapshot,
		targetOf: () => undefined,
		local: runLocal,
		async settled() {
			await cache.refetchQueries({
				queryKey: [queryRoots.settings, client.identity],
			});
			void invalidateAllButLive(cache);
		},
		refresh: () =>
			void cache.invalidateQueries({ queryKey: [queryRoots.settings] }),
		documents: { [SETTINGS_DOCUMENT]: access },
		describeRejection: (code) => (code ? settingsMessages[code] : undefined),
		validateStructure(structure, input, secrets) {
			if (
				![
					"structure:settings.add-connection@1",
					"structure:settings.add-connection@2",
				].includes(structure)
			)
				return { status: "accepted", message: "" };
			const checked = prepareConnectionRegistration(
				input,
				secrets.some((s) => typeof s.value === "string" && s.value.length > 0),
			);
			if (checked.ok) return { status: "accepted", message: "" };
			const label = artifact.collections
				?.flatMap((c) => c.create?.fields ?? [])
				.find((f) => f.fieldId === checked.field)?.label;
			return {
				status: "rejected",
				message: `${label ? `${label}: ` : ""}${checked.message}`,
			};
		},
		editLocal(key, wire) {
			const catalogResult = modelCatalog.edit(key, wire);
			if (catalogResult) return catalogResult;
			if (key !== "speech.target" || voice.targets.length < 2) return null;
			if (!voice.targets.some((t) => t.value === wire))
				return { status: "rejected", message: "未登録の読み上げ先です" };
			voice.chooseTarget(wire);
			return { status: "accepted", message: "" };
		},
	};
}

export const settingsWebAdapter: WebArtifactAdapter = {
	adapterRef: SETTINGS_ADAPTER_REF,
	useArtifact: useSettingsArtifact,
};

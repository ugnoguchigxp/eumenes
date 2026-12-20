import { createRoot } from "react-dom/client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArtifactRenderer } from "@eumenes/artifact-ui";
import "@eumenes/design-system/styles";
import "@eumenes/artifact-ui/styles";
import { createClient } from "../../client";
import bundle from "../../api/domains/capabilities/bundles/settings-world.bundle.json";
import { artifactDefinitionV1 } from "../../api/domains/capabilities/contracts";
import {
	collectionResource,
	defaultPaging,
} from "../../web/src/domains/toolchain-artifacts/collections";
import { HistoryTopics } from "../../web/src/workspace/HistoryTopics";
import { settingsWebAdapter } from "../../web/src/domains/settings-data/adapter";
import { ToolchainArtifactHost } from "../../web/src/domains/toolchain-artifacts/ToolchainArtifactHost";
import { createWebAdapterRegistry } from "../../web/src/domains/toolchain-artifacts/registry";

const artifact = artifactDefinitionV1.parse(bundle.artifacts.at(-1));
const row = {
	id: "pair-1",
	contextKey: "pair-1.revision-1",
	expect: "revision-1",
	classification: "重複の候補",
	left: "音声サービス　利用可能",
	right: "音声サービス　動作可能",
	leftEvidence: "受付中であると本人が報告した。",
	rightEvidence: "同じ日に稼働を確認した。",
};
const savedPair = {
	id: "automatically-reviewed-pair",
	contextKey: "automatically-reviewed-pair.revision-1",
	expect: "revision-1",
	status: "適用済み",
	kind: "同じ出来事の言い換え",
	left: "引っ越し先　川崎",
	right: "転居先　川崎",
	representative: "引っ越し先",
};
const snapshot = Object.fromEntries(
	(artifact.collections ?? []).map((collection) => [
		collection.source,
		collectionResource({
			collection,
			revision: 1,
			query: defaultPaging,
			busy: false,
			data: {
				items:
					collection.source === "world-reviews"
						? [row]
						: collection.source === "world-consolidations"
							? [savedPair]
							: [],
			},
			bindings: artifact.actionBindings,
		}),
	]),
);

const client = createClient(location.origin);
const adapters = createWebAdapterRegistry([settingsWebAdapter]);
function CurationSettings() {
	const [screen, setScreen] = useState("settings.ai-connections@14");
	return (
		<ToolchainArtifactHost
			client={client}
			adapters={adapters}
			artifactId={
				screen === "settings.changes@4" ? "changes-tab" : "connections-tab"
			}
			artifactRevisionId={`artifact:${screen}`}
			onNavigate={(id) => {
				if (id !== "settings.changes") return false;
				setScreen("settings.changes@4");
				return true;
			}}
		/>
	);
}

createRoot(document.getElementById("root")!).render(
	<QueryClientProvider client={new QueryClient()}>
		{location.search === "?settings" ? (
			<CurationSettings />
		) : (
			<>
				<HistoryTopics client={client} conversationId="main" />
				<ArtifactRenderer
					definition={JSON.stringify(artifact.variants[0]!.definition)}
					runtime={{
						snapshot,
						dispatch: async (event) => {
							document.body.dataset.reviewAction = JSON.stringify(event);
							return { status: "accepted", message: "" };
						},
					}}
				/>
			</>
		)}
	</QueryClientProvider>,
);

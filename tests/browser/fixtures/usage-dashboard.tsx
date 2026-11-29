import { createRoot } from "react-dom/client";
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToolchainArtifactHost } from "../../../web/src/domains/toolchain-artifacts/ToolchainArtifactHost";
import { createWebAdapterRegistry } from "../../../web/src/domains/toolchain-artifacts/registry";
import { usageWebAdapter } from "../../../web/src/domains/usage/toolchain-adapter";
import { menuEntries } from "../../../web/src/domains/toolchain-artifacts/launcher";
import type { EumenesClient } from "../../../client";
import type { UsageDashboardResource } from "@eumenes/artifact-ui/contracts";
import type { ArtifactDefinitionV1 } from "../../../api/domains/capabilities/contracts";
import bundle from "../../../api/domains/capabilities/bundles/usage-dashboard.bundle.json";
import "@eumenes/design-system/styles";
import "@eumenes/artifact-ui/styles";

const artifact = bundle.artifacts.find(
	(a) => a.id === "usage.dashboard" && a.revision === 3,
) as ArtifactDefinitionV1;
const revision = "artifact:usage.dashboard@3";
const hub = bundle.artifacts.find(
	(a) => a.id === "settings.hub" && a.revision === 10,
) as ArtifactDefinitionV1;
const hubRevision = "artifact:settings.hub@10";
const entries = [
	{
		artifactRevisionId: revision,
		artifactId: "usage.dashboard",
		title: "利用状況",
		launcher: artifact.launcher,
		adapterRef: "adapter:usage@1",
	},
	{
		artifactRevisionId: hubRevision,
		artifactId: "settings.hub",
		title: "設定",
		launcher: hub.launcher,
		adapterRef: "adapter:settings@1",
	},
];
document.documentElement.dataset.topMenu = menuEntries(entries)
	.map((entry) => entry.title)
	.join(",");
const localDay = (n: number) =>
	new Date(n + 9 * 3600000).toISOString().slice(0, 10);
const today = localDay(Date.now());
const summary = {
	count: 108,
	liveCount: 108,
	seconds: 2538,
	estimate: "1.269000000000",
	unconfirmed: 1,
	missing: 1,
	unpriced: 1,
	active: 0,
};
let rateRevision = 0;
const rates: UsageDashboardResource["rates"] = [];
let sourceReads = 0;
const client = {
	identity: "usage-browser-fixture",
	toolchainArtifacts: async () => entries,
	toolchainArtifact: async (requested: string) => ({
		artifact: requested === hubRevision ? hub : artifact,
		artifactRevisionId: requested,
		digest: "fixture",
		scopeRef: "scope:main",
	}),
	toolchainArtifactSource: async (
		_revision: string,
		_source: string,
		_target: unknown,
		_signal: unknown,
		params?: UsageDashboardResource["query"],
	) => {
		sourceReads++;
		const query = params ?? {
			start: today.slice(0, 8) + "01",
			end: today,
			service: "live",
			model: "",
			connectionId: "",
			pageIndex: 0,
		};
		const data: UsageDashboardResource = {
			kind: "usage-dashboard",
			revision: rateRevision,
			asOf: new Date().toISOString(),
			timezone: "Asia/Tokyo",
			query,
			summary:
				query.model === "voice-other"
					? { ...summary, seconds: 120, liveCount: 1, count: 1 }
					: summary,
			daily: Array.from({ length: 7 }, (_, i) => ({
				...summary,
				date: localDay(Date.now() - (6 - i) * 86400000),
				seconds: (i + 1) * 80,
				estimate: String((i + 1) / 100),
			})),
			groups: [
				{
					...summary,
					service: "live",
					model: query.model || "voice-fixture",
					connectionName: "Voice",
				},
			],
			rows: Array.from({ length: 25 }, (_, i) => ({
				id: String(i + query.pageIndex * 25),
				service: "live",
				model: query.model || "voice-fixture",
				connectionName: "Voice",
				connectionId: "voice",
				started: new Date().toISOString(),
				ended: new Date().toISOString(),
				status: "closed",
				seconds: 60,
				confirmed: true,
				test: false,
				estimate: "0.030000000000",
				rateId: null,
			})),
			total: 108,
			pageSize: 25,
			rates,
			models: ["voice-fixture", "voice-other"],
			liveModels: ["voice-fixture", "voice-other"],
			connections: [{ id: "voice", name: "Voice" }],
		};
		document.documentElement.dataset.reads = String(sourceReads);
		document.documentElement.dataset.queryModel = query.model;
		return { revision: rateRevision, data };
	},
	submitToolchainAction: async (event: {
		eventId: string;
		input: Record<string, string>;
	}) => {
		rateRevision++;
		rates.unshift({
			id: String(rateRevision),
			...event.input,
			checkedAt: new Date().toISOString(),
		} as UsageDashboardResource["rates"][number]);
		document.documentElement.dataset.writes = String(rateRevision);
		return {
			httpStatus: 200,
			view: {
				eventId: event.eventId,
				status: "accepted",
				createdAt: new Date().toISOString(),
				result: {
					version: 1,
					executionId: "fixture",
					artifactRevisionId: revision,
					outcome: "completed",
					resultRefs: [],
					artifactRefs: [],
					receipt: { id: "save", revision: rateRevision },
				},
			},
		};
	},
} as unknown as EumenesClient;
const cache = new QueryClient({
	defaultOptions: { queries: { retry: false } },
});
function Fixture() {
	const [selected, setSelected] = useState(hubRevision);
	return (
		<QueryClientProvider client={cache}>
			<main
				style={{
					margin: "16px auto",
					maxWidth: 940,
					border: "1px solid var(--border)",
					borderRadius: 10,
					overflow: "hidden",
				}}
			>
				<ToolchainArtifactHost
					key={selected}
					client={client}
					adapters={createWebAdapterRegistry([usageWebAdapter])}
					artifactId="usage-fixture"
					artifactRevisionId={selected}
					onNavigate={(id) => {
						if (id !== "usage.dashboard") return false;
						setSelected(revision);
						return true;
					}}
					visible
				/>
			</main>
		</QueryClientProvider>
	);
}
createRoot(document.getElementById("root")!).render(<Fixture />);

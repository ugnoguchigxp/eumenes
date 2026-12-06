import { useQuery } from "@tanstack/react-query";
import type { DropDuelResource } from "./view";
import { dropDuelQueryRoot } from "./query";
import type {
	AdapterHostContext,
	AdapterState,
	WebArtifactAdapter,
} from "../../../web/src/domains/toolchain-artifacts/registry";
import { queryRoots } from "../../../web/src/queryKeys";

/**
 * The real-time duel runs on the screen; the backend only keeps the phases the screen reports and tells them to
 * the conversation. The screen shows the agent's name on the side the decision model plays.
 */
function useDropDuelArtifact({
	client,
	artifactRevisionId,
	visible,
}: AdapterHostContext): AdapterState {
	const query = useQuery({
		queryKey: [dropDuelQueryRoot, client.identity, artifactRevisionId],
		queryFn: ({ signal }) =>
			client.toolchainArtifactSource(
				artifactRevisionId,
				"drop-duel",
				undefined,
				signal,
			),
		placeholderData: (previous) => previous,
		enabled: visible,
		retry: false,
	});
	const settings = useQuery({
		queryKey: [queryRoots.settings, client.identity],
		queryFn: () => client.settings(),
		enabled: visible && typeof client.settings === "function",
		retry: 0,
	});
	const agentName = settings.data?.general.agentName?.trim() || "Eumenes";
	const data = query.data?.data as DropDuelResource | undefined;
	return {
		screenState:
			data && !query.isError ? { contentRevision: data.revision } : {},
		phase: data
			? { kind: "ready" }
			: query.isError
				? {
						kind: "error",
						message: "対戦画面を読み込めません。接続を確認してください。",
					}
				: { kind: "loading" },
		snapshot: data ? { "drop-duel": { ...data, agentName } } : {},
		targetOf: () => undefined,
		async local() {
			return { status: "rejected", message: "操作を確認してください。" };
		},
		// A phase changes nothing the screen reads: the game keeps running without reloading.
		async settled() {},
		refresh() {
			void query.refetch();
		},
		describeRejection(code) {
			return (
				{
					invalid_drop_duel_input: `局面を${agentName}に伝えられませんでした。`,
				} as Record<string, string>
			)[code ?? ""];
		},
	};
}

export const dropDuelWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:drop-duel@1",
	useArtifact: useDropDuelArtifact,
};

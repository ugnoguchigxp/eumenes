import { useQuery } from "@tanstack/react-query";
import type { OthelloBoardResource } from "./view";
import { othelloQueryRoot } from "./query";
import type {
	AdapterHostContext,
	AdapterState,
	WebArtifactAdapter,
} from "../../../web/src/domains/toolchain-artifacts/registry";
import { queryRoots } from "../../../web/src/queryKeys";

/**
 * The Othello screen reads the saved game; every move, new game and request to the conversation to choose again is a
 * write the backend checks. A saved change (the conversation placed a disc) reads it again.
 */
function useOthelloArtifact({
	client,
	artifactRevisionId,
	visible,
}: AdapterHostContext): AdapterState {
	const query = useQuery({
		queryKey: [othelloQueryRoot, client.identity, artifactRevisionId],
		queryFn: ({ signal }) =>
			client.toolchainArtifactSource(
				artifactRevisionId,
				"othello",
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
	const refresh = () => {
		void query.refetch();
	};
	const data = query.data?.data as OthelloBoardResource | undefined;
	return {
		// The game revision on screen, so the conversation reads the saved board only when it is the one drawn.
		// A failed reload leaves the last board up; its revision is then not vouched for.
		screenState:
			data && !query.isError ? { contentRevision: data.revision } : {},
		phase: data
			? { kind: "ready" }
			: query.isError
				? {
						kind: "error",
						message: "対局を読み込めません。接続を確認してください。",
					}
				: { kind: "loading" },
		snapshot: data
			? {
					othello: {
						...data,
						agentName,
						// Only the screen's own write locks the board (the host's pending action), not a reload after a
						// change elsewhere: every saved change reloads the board.
						message: query.isError
							? "最新の盤面を読み込めませんでした。表示は最後に読み込んだ時点の盤面です。"
							: "",
					},
				}
			: {},
		targetOf: () => undefined,
		async local() {
			return { status: "rejected", message: "操作を確認してください。" };
		},
		async settled() {
			await query.refetch();
		},
		refresh,
		describeRejection(code) {
			return (
				{
					revision_conflict:
						"盤面が別の画面で進みました。最新の盤面を読み込みました。",
					othello_illegal_move: "そこには置けません。",
					othello_not_user_turn: "今はあなたの番ではありません。",
					othello_not_opponent_turn: `${agentName}の番ではないため、考え直しを頼めません。最新の盤面を読み込みました。`,
					othello_opponent_unavailable: `今は${agentName}を相手にした対局を始められません。相手をAIにして始めてください。`,
					othello_game_over:
						"この対局は終わっています。新しい対局を始めてください。",
					invalid_othello_input: "操作を確認してください。",
				} as Record<string, string>
			)[code ?? ""];
		},
	};
}
export const othelloWebAdapter: WebArtifactAdapter = {
	adapterRef: "adapter:othello@1",
	useArtifact: useOthelloArtifact,
};

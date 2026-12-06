import { useQuery } from "@tanstack/react-query";
import type { OthelloBoardResource } from "@eumenes/artifact-ui/contracts";
import type {
	AdapterHostContext,
	AdapterState,
	WebArtifactAdapter,
} from "../toolchain-artifacts/registry";

/** The Othello screen reads the saved game; every move and new game is a write the backend checks. */
function useOthelloArtifact({
	client,
	artifactRevisionId,
	visible,
}: AdapterHostContext): AdapterState {
	const query = useQuery({
		queryKey: ["othello-board", client.identity, artifactRevisionId],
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
						busy: query.isFetching,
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

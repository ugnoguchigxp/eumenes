import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToolchainArtifactHost } from "../../../web/src/domains/toolchain-artifacts/ToolchainArtifactHost";
import { createWebAdapterRegistry } from "../../../web/src/domains/toolchain-artifacts/registry";
import { othelloWebAdapter } from "../../../web/src/domains/othello/toolchain-adapter";
import { menuEntries } from "../../../web/src/domains/toolchain-artifacts/launcher";
import type { EumenesClient } from "../../../client";
import type { ArtifactDefinitionV1 } from "../../../api/domains/capabilities/contracts";
import type { Cell, GameState } from "../../../api/domains/othello/contracts";
import { chooseMove } from "../../../api/domains/othello/service/ai";
import {
	boardData,
	newGame,
	userMove,
} from "../../../api/domains/othello/service/game";
import bundle from "../../../api/domains/capabilities/bundles/othello.bundle.json";
import "@eumenes/design-system/styles";
import "@eumenes/artifact-ui/styles";

/**
 * The registered Othello screen without a server: the client stub keeps one game in memory and
 * plays it with the domain's own rules and AI, so the browser drives the real game logic.
 */
const artifact = bundle.artifacts[0] as ArtifactDefinitionV1;
const revisionId = "artifact:othello.board@1";
const entries = [
	{
		artifactRevisionId: revisionId,
		artifactId: "othello.board",
		title: "オセロ",
		launcher: artifact.launcher,
		adapterRef: "adapter:othello@1",
	},
];
document.documentElement.dataset.topMenu = menuEntries(entries)
	.map((entry) => entry.title)
	.join(",");
const board = (...rows: string[]): Cell[] =>
	rows.flatMap((row) =>
		[...row].map((c) => (c === "B" ? "black" : c === "W" ? "white" : null)),
	);
/** `#ai-pass`: the AI has no answer after a1. `#user-pass`: after a1 the user must pass and the game ends. */
const scenarios: Record<string, Cell[]> = {
	"#ai-pass": board(
		".WB.....",
		"........",
		"......WB",
		"........",
		"........",
		"........",
		"........",
		"........",
	),
	"#user-pass": board(
		".WB.....",
		"........",
		"......BW",
		"........",
		"........",
		"......BW",
		"........",
		"........",
	),
};
const scenario = scenarios[location.hash];
let game: GameState = scenario
	? { userColor: "black", board: scenario, turn: "black", events: [] }
	: newGame("black", chooseMove);
let revision = 0;
const client = {
	identity: "othello-browser-fixture",
	toolchainArtifacts: async () => entries,
	toolchainArtifact: async () => ({
		artifact,
		artifactRevisionId: revisionId,
		digest: "fixture",
		scopeRef: "scope:main",
	}),
	toolchainArtifactSource: async () => ({
		revision,
		data: boardData(game, revision),
	}),
	submitToolchainAction: async (event: {
		eventId: string;
		actionId: string;
		input: Record<string, string>;
	}) => {
		const rejected = (code: string) => ({
			httpStatus: 200,
			view: {
				eventId: event.eventId,
				status: "rejected",
				errorCode: code,
				createdAt: new Date().toISOString(),
			},
		});
		if (Number(event.input.expectedRevision) !== revision)
			return rejected("revision_conflict");
		try {
			game =
				event.actionId === "start"
					? newGame(event.input.userColor as "black" | "white", chooseMove)
					: userMove(game, event.input.cell!, chooseMove);
		} catch (error) {
			return rejected((error as Error).message);
		}
		revision++;
		document.documentElement.dataset.writes = String(revision);
		return {
			httpStatus: 200,
			view: {
				eventId: event.eventId,
				status: "accepted",
				createdAt: new Date().toISOString(),
				result: {
					version: 1,
					executionId: event.eventId,
					artifactRevisionId: revisionId,
					outcome: "completed",
					resultRefs: [],
					artifactRefs: [],
					receipt: { id: event.eventId, revision },
				},
			},
		};
	},
} as unknown as EumenesClient;
const cache = new QueryClient({
	defaultOptions: { queries: { retry: false } },
});
createRoot(document.getElementById("root")!).render(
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
				client={client}
				adapters={createWebAdapterRegistry([othelloWebAdapter])}
				artifactId="othello-fixture"
				artifactRevisionId={revisionId}
				visible
			/>
		</main>
	</QueryClientProvider>,
);

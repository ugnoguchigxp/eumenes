import type { WebArtifactAdapter } from "../web/src/domains/toolchain-artifacts/registry";
import { chessQueryRoot } from "./chess/web/query";
import { othelloQueryRoot } from "./othello/web/query";

/**
 * The apps' Web adapters, as the workspace sees them. Each loads when the user opens its screen; the workspace
 * names no app and takes the loaders and query roots from here only.
 */
export const appWebAdapterLoaders: ReadonlyArray<{
	adapterRef: string;
	load: () => Promise<WebArtifactAdapter>;
}> = [
	{
		adapterRef: "adapter:web-blender@1",
		load: async () =>
			(await import("./web-blender/web/toolchain-adapter")).blenderWebAdapter,
	},
	{
		adapterRef: "adapter:othello@1",
		load: async () =>
			(await import("./othello/web/toolchain-adapter")).othelloWebAdapter,
	},
	{
		adapterRef: "adapter:chess@1",
		load: async () =>
			(await import("./chess/web/toolchain-adapter")).chessWebAdapter,
	},
	{
		adapterRef: "adapter:drop-duel@1",
		load: async () =>
			(await import("./drop-duel/web/toolchain-adapter")).dropDuelWebAdapter,
	},
];

/**
 * Query roots read again when the conversation changes saved data: the conversation can move on the open boards
 * (the duel's screen keeps no saved state the conversation changes).
 */
export const appChangeRoots: readonly string[] = [
	"web-blender",
	othelloQueryRoot,
	chessQueryRoot,
];

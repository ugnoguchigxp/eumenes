import type { BlenderSnapshot } from "./web-blender/web/view";
import type { ComponentType } from "react";
import type { ArtifactRequest } from "@eumenes/artifact-ui/contracts";
import type { ChessBoardResource } from "./chess/web/view";
import type { DropDuelResource } from "./drop-duel/web/view";
import type { OthelloBoardResource } from "./othello/web/view";

/**
 * The apps' screens, as the artifact library sees them. Every app view reads one host source and has an optional
 * title; the library names no app and takes its views, data and actions from here only.
 */
export const appViews = {
	"web-blender": { name: "WebBlender", label: "Web Blender" },
	"othello-board": { name: "OthelloBoard", label: "オセロの盤面" },
	"chess-board": { name: "ChessBoard", label: "チェスの盤面" },
	"drop-duel": { name: "DropDuel", label: "ぷにぷにドロップ" },
} as const;
export type AppView = keyof typeof appViews;

type AppViewComponent = ComponentType<{ request: ArtifactRequest }>;
/** Each app view loads on first use. */
export const appViewLoaders: Record<AppView, () => Promise<AppViewComponent>> =
	{
		"web-blender": () =>
			import("./web-blender/web/view").then((m) => m.BlenderView),
		"othello-board": () =>
			import("./othello/web/view").then((m) => m.OthelloBoardView),
		"chess-board": () =>
			import("./chess/web/view").then((m) => m.ChessBoardView),
		"drop-duel": () =>
			import("./drop-duel/web/view").then((m) => m.DropDuelView),
	};

/** The data the apps' screens read from their sources. */
export type AppResource =
	| BlenderSnapshot
	| OthelloBoardResource
	| ChessBoardResource
	| DropDuelResource;

/** The screen actions the apps' views send (bound to operations in each app's bundle). */
export type AppAction =
	| "blender-project"
	| "blender-review"
	| "blender-manual"
	| "othello-move"
	| "othello-start"
	| "othello-retry-opponent"
	| "chess-move"
	| "chess-start"
	| "chess-retry-opponent"
	| "drop-duel-phase";

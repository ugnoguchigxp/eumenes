import type { Database } from "bun:sqlite";
import type { Run } from "../contracts";
import type { DialogueDeps } from "./context";
import type { ToolchainRuntimeMeta } from "../../capabilities";
import { currentRunScreen } from "./run-screen";

type ScreenRun = Pick<Run, "id" | "conversationId" | "sourceKind">;

function screenAdapters(deps: DialogueDeps, db: Database, run?: ScreenRun) {
	const screen = run && currentRunScreen(deps, db, run);
	if (screen?.phase !== "ready") return [];
	const registered = deps.toolchains?.screenInTransaction?.(
		db,
		screen.artifactRevisionId,
	);
	const variant = screen.variantId ?? registered?.defaultVariant;
	return variant && registered?.variants.includes(variant)
		? registered.adapterRefs
		: [];
}

export function screenAllowsToolchain(
	deps: DialogueDeps,
	db: Database,
	run: ScreenRun | undefined,
	runtime: ToolchainRuntimeMeta,
) {
	const binding = runtime.binding;
	return (
		!binding?.requiresScreen ||
		screenAdapters(deps, db, run).includes(binding.adapterRef)
	);
}

/**
 * The toolchains whose runtime is available now: bound chains while their adapter is available, the others by
 * host capability. A search offers only these.
 */
export function availableToolchainsInTransaction(
	deps: DialogueDeps,
	db: Database,
	run?: Run,
): Set<string> {
	return new Set(readyCatalog(deps, db, run).map((entry) => entry.id));
}

export function readyCatalog(
	deps: DialogueDeps,
	db: Database,
	run?: ScreenRun,
) {
	const { agents, toolchains } = deps;
	if (!toolchains) return [];
	const ready = (requires: string | undefined) =>
		requires === undefined || requires === "world"
			? !!agents
			: requires === "excalidraw"
				? !!deps.excalidraw
				: requires === "object-recognition"
					? !!deps.objectRecognition
					: requires === "image"
						? !!deps.image
						: requires === "music"
							? !!deps.music
							: false;
	const adapters = screenAdapters(deps, db, run);
	return toolchains
		.catalogInTransaction(db)
		.filter(({ runtime }) =>
			runtime.binding
				? runtime.binding.available &&
					(!runtime.binding.requiresScreen ||
						adapters.includes(runtime.binding.adapterRef))
				: ready(runtime.requires),
		);
}

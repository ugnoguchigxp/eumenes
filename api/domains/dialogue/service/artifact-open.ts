import type { Database } from "bun:sqlite";
import type { WorkSource } from "../repository/work-intake";
import type { DialogueDeps } from "./context";
import { lineText, nameKey } from "./input-text";

export type ArtifactRequest = {
	kind: "open_artifact" | "read_screen_result";
	artifactRevisionId: string;
	sources: readonly WorkSource[];
};

/** Match the top-level launcher menu, including only usable public revisions. */
export function artifactLaunchers(deps: DialogueDeps, db: Database) {
	return (deps.artifactCatalog?.artifactsInTransaction(db) ?? [])
		.filter(({ launcher }) => !launcher?.group)
		.map(({ artifactRevisionId, title, launcher, toolchainId }) => ({
			id: artifactRevisionId,
			title: lineText(title),
			label: lineText(launcher?.label ?? title),
			...(toolchainId ? { toolchainId } : {}),
		}));
}

type Launcher = ReturnType<typeof artifactLaunchers>[number];

export function resolveArtifactOpen(
	launchers: readonly Launcher[],
	query: string,
	readResult = false,
): { artifactRevisionId: string } | { say: string } {
	const key = nameKey(query);
	const candidates = launchers.map((entry) => ({
		entry,
		keys: [
			entry.id,
			entry.id.replace(/^artifact:|@[0-9]+$/g, ""),
			entry.label,
			entry.title,
		].map(nameKey),
	}));
	const exact = candidates.filter(({ keys }) => keys.includes(key));
	if (exact.length === 1) return { artifactRevisionId: exact[0]!.entry.id };
	if (readResult) return { say: "どの画面の最終結果を確認しますか？" };
	const possible = exact.length
		? exact
		: candidates.filter(({ keys }) => keys.some((name) => name.includes(key)));
	if (!possible.length)
		return { say: "公開中の画面から、指定された画面を特定できませんでした。" };
	const labels = new Set(possible.map(({ entry }) => nameKey(entry.label)));
	const names = possible.map(({ entry: { id, label } }) =>
		labels.size === possible.length ? `「${label}」` : `「${label}」（${id}）`,
	);
	return {
		say:
			names.length === 1
				? `${names[0]}の画面を表示しますか？`
				: `${names.join("、")}のうち、どの画面を表示しますか？`,
	};
}

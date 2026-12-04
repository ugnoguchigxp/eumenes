import { createRoot } from "react-dom/client";
import { ArtifactRenderer, type ArtifactRuntime } from "@eumenes/artifact-ui";
import { importMarkdown } from "@eumenes/design-system/markdown";
import { ArtifactPanel } from "../../web/src/components/domains/artifact/ArtifactPanel";
import "@eumenes/design-system/styles";
import "@eumenes/artifact-ui/styles";
import "../../web/src/app.css";
import "../../web/src/domains/toolchain-artifacts/ToolchainArtifactHost.css";

const markdown = `# 調査メモ\n\n2026-11-15時点。\n\n- [ ] 更新を確認する\n\n${Array.from({ length: 110 }, (_, i) => `段落${i + 1}: ${"条件と根拠の説明。".repeat(10)}`).join("\n\n")}\n\n末尾の留保: 地域ごとの条件は未確認。\n\n## 出典\n\n- [一次資料](https://example.com/original)\n`;
const current = {
	id: "research-note",
	title: "調査メモ",
	document: importMarkdown(markdown),
	markdown,
	revision: 1,
	sourceId: `wiki-${"a".repeat(32)}`,
	remote: {
		id: `wiki-${"a".repeat(32)}`,
		etag: `"${"b".repeat(64)}"`,
		namespace: "eumenes",
		path: "notes/調査メモ.md",
	},
	dirty: false,
	saveState: "saved",
	saveError: null,
};
const definition = JSON.stringify({
	view: "markdown-workspace",
	source: "markdown-workspace",
	title: "Markdown",
});
const runtime: ArtifactRuntime = {
	snapshot: {
		"markdown-workspace": {
			kind: "markdown-workspace",
			current,
			revision: 1,
			documents: [],
			library: [],
			archiveAvailable: true,
			sessionState: null,
			busy: false,
		},
	},
	dispatch: async () => ({ status: "accepted", message: "" }),
};
createRoot(document.getElementById("root")!).render(
	<div style={{ height: "100%", display: "grid" }}>
		<ArtifactPanel
			tabs={[
				{
					id: current.id,
					kind: "toolchain",
					title: "Markdown",
					artifactRevisionId: "artifact:markdown.workspace@6",
				},
			]}
			activeTabId={current.id}
			onSelect={() => {}}
			onClose={() => {}}
			renderToolchain={() => (
				<div className="toolchain-artifact">
					<ArtifactRenderer definition={definition} runtime={runtime} />
				</div>
			)}
		/>
	</div>,
);

import { DrawingArtifact } from "../domains/excalidraw/DrawingArtifact";
import type { EumenesClient } from "../../../client";
import { useArtifactWorkspace } from "../domains/artifact";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ArtifactPanel } from "../components/domains/artifact/ArtifactPanel";
import { MusicArtifact } from "../components/domains/music/MusicArtifact";
import { ToolchainArtifactHost } from "../domains/toolchain-artifacts/ToolchainArtifactHost";
import {
	prepareToolchainAdapter,
	toolchainWebAdapters,
} from "./toolchain-adapters";

function openUIViewOf(definition: string): unknown {
	try {
		return (JSON.parse(definition) as { view?: unknown }).view;
	} catch {
		return undefined;
	}
}

export default function WorkspaceArtifacts({
	client,
	artifacts,
	openById,
	openResource,
	onCloseTab,
}: {
	client: EumenesClient;
	artifacts: ReturnType<typeof useArtifactWorkspace>;
	openById: (artifactId: string) => Promise<boolean>;
	openResource: (uri: string) => void;
	/** Closing a tab goes through the specialist session: unsaved work asks first. */
	onCloseTab: (tabId: string) => void;
}) {
	return artifacts.tabs.length > 0 ? (
		<ErrorBoundary label="artifact">
			<ArtifactPanel
				tabs={artifacts.tabs}
				activeTabId={artifacts.activeTabId}
				panelRef={artifacts.panelRef}
				onSelect={artifacts.select}
				onClose={onCloseTab}
				onOpenResource={openResource}
				renderToolchain={(tab, visible) => (
					<ErrorBoundary key={tab.id} label="artifact-tab">
						<ToolchainArtifactHost
							client={client}
							adapters={toolchainWebAdapters}
							artifactRevisionId={tab.artifactRevisionId}
							artifactId={tab.id}
							variantId={tab.variantId}
							targetRef={tab.targetRef}
							visible={visible}
							onTargetChange={(ref) => artifacts.setTarget(tab.id, ref)}
							onNavigate={openById}
							onOpenResource={openResource}
							prepareAdapter={prepareToolchainAdapter}
						/>
					</ErrorBoundary>
				)}
				renderOpenUI={(definition) => (
					<ErrorBoundary label="artifact-tab">
						{openUIViewOf(definition) === "drawing-workspace" ? (
							<DrawingArtifact client={client} definition={definition} />
						) : (
							<MusicArtifact
								key={definition}
								client={client}
								definition={definition}
							/>
						)}
					</ErrorBoundary>
				)}
			/>
		</ErrorBoundary>
	) : null;
}

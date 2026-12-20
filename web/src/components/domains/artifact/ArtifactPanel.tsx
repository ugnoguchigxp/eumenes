import {
	Tabs,
	TabsList,
	TabsTrigger,
	TabsContent,
} from "@eumenes/design-system";
import { useEffect, useRef, type RefObject, type ReactNode } from "react";
import type { ArtifactTab } from "../../../domains/artifact";
import { renderSafeMarkdown } from "../conversation";

export function ArtifactPanel({
	tabs,
	activeTabId,
	panelRef,
	onSelect,
	onClose,
	onOpenResource,
	renderToolchain,
	renderOpenUI,
}: {
	tabs: ArtifactTab[];
	activeTabId: string | null;
	panelRef?: RefObject<HTMLElement | null>;
	onSelect: (tabId: string) => void;
	onClose: (tabId: string) => void;
	onOpenResource?: (uri: string) => void;
	/** Registered (data-driven) artifacts stay mounted while hidden, like their clocks. */
	renderToolchain?: (
		tab: Extract<ArtifactTab, { kind: "toolchain" }>,
		visible: boolean,
	) => ReactNode;
	renderOpenUI?: (definition: string) => ReactNode;
}) {
	const active = tabs.find((tab) => tab.id === activeTabId);
	const fallback = useRef<HTMLElement>(null);
	const panel = panelRef ?? fallback;
	function close(tabId: string) {
		const content = [
			...(panel.current?.querySelectorAll<HTMLElement>("[data-artifact-tab]") ??
				[]),
		].find((el) => el.dataset.artifactTab === tabId);
		const event = new CustomEvent("eumenes:artifact-close", {
			cancelable: true,
			detail: { close: () => onClose(tabId) },
		});
		content?.dispatchEvent(event);
		if (!event.defaultPrevented) onClose(tabId);
	}
	useEffect(() => {
		if (window.matchMedia("(max-width: 700px)").matches)
			panel.current?.scrollIntoView({ block: "start" });
	}, [activeTabId, panel]);
	return (
		<Tabs value={activeTabId ?? ""} onValueChange={onSelect} asChild>
			<aside
				ref={panel}
				className="artifact-panel"
				aria-label="アーティファクト"
			>
				<header className="artifact-panel-header">
					<TabsList variant="workspace" aria-label="アーティファクトのタブ">
						{tabs.map((tab) => (
							<TabsTrigger
								key={tab.id}
								value={tab.id}
								onClose={() => close(tab.id)}
								closeLabel={`${tab.title}を閉じる`}
							>
								{tab.title}
							</TabsTrigger>
						))}
					</TabsList>
				</header>
				{tabs.map((tab) =>
					tab.kind === "toolchain" ? (
						<TabsContent
							key={tab.openingId ?? tab.id}
							data-artifact-opening={tab.openingId}
							value={tab.id}
							forceMount
							className="artifact-panel-body"
							hidden={tab.id !== activeTabId}
						>
							{renderToolchain?.(tab, tab.id === activeTabId)}
						</TabsContent>
					) : null,
				)}
				{active?.kind === "markdown" && (
					<TabsContent
						key={active.openingId ?? active.id}
						data-artifact-opening={active.openingId}
						value={active.id}
						className="artifact-panel-body"
					>
						{/* Native links dispatch click on Enter as well. */}
						{/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
						<div
							className="markdown-content"
							onClick={(event) => {
								if (!(event.target instanceof Element)) return;
								const href = event.target.closest("a")?.getAttribute("href");
								if (!href || !/^eumenes:/i.test(href)) return;
								event.preventDefault();
								onOpenResource?.(href);
							}}
							// sanitized by renderSafeMarkdown
							dangerouslySetInnerHTML={{
								__html: renderSafeMarkdown(active.content),
							}}
						/>
					</TabsContent>
				)}
				{tabs
					.filter(
						(tab): tab is Extract<ArtifactTab, { kind: "openui" }> =>
							tab.kind === "openui" &&
							(tab.id === activeTabId || tab.keepMounted === true),
					)
					.map((tab) => (
						<TabsContent
							key={tab.openingId ?? tab.id}
							value={tab.id}
							data-artifact-opening={tab.openingId}
							data-artifact-tab={tab.id}
							forceMount
							hidden={tab.id !== activeTabId}
							className="artifact-panel-body"
						>
							{renderOpenUI?.(tab.definition)}
						</TabsContent>
					))}
			</aside>
		</Tabs>
	);
}

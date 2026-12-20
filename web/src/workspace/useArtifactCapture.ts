import { useLayoutEffect, useState } from "react";
import type { useArtifactWorkspace } from "../domains/artifact";
import type { ArtifactCapture } from "../../../api/domains/conversation/contracts";
import type { ToolchainArtifactEntry } from "../../../client/toolchain-actions";

type Observation<T> = T extends ArtifactCapture
	? Omit<T, "settingsRevision">
	: never;
export type CaptureIntent = {
	id: string;
	name: string;
	take: (signal: AbortSignal) => Promise<{
		file: File;
		observed: Observation<ArtifactCapture>;
	}>;
};
type Workspace = ReturnType<typeof useArtifactWorkspace>;

/** Only a registered, eligible screen can reserve an image. The send path alone reads pixels. */
export function useArtifactCapture(
	workspace: Workspace,
	conversationId: string,
	entries: readonly Pick<
		ToolchainArtifactEntry,
		"artifactRevisionId" | "automaticCapture"
	>[],
) {
	const { active: tab, panelRef, tabs } = workspace;
	const [slots, setSlots] = useState(new Map<string, CaptureIntent | null>());
	const opening = (id: string) => conversationId + "/" + id;
	const registration =
		tab?.kind === "toolchain"
			? entries.find(
					(entry) => entry.artifactRevisionId === tab.artifactRevisionId,
				)
			: undefined;
	const allowed =
		tab?.kind !== "toolchain" ||
		(registration && registration.automaticCapture !== false);
	const key = allowed && tab?.openingId ? opening(tab.openingId) : undefined;
	const open = new Set(
		tabs.flatMap((t) => (t.openingId ? [opening(t.openingId)] : [])),
	);
	if ([...slots.keys()].some((id) => !open.has(id)))
		setSlots(new Map([...slots].filter(([id]) => open.has(id))));
	const slot = key ? slots.get(key) : null;
	const pending = slot === undefined;
	useLayoutEffect(() => {
		if (!tab || !key || !pending) return;
		const frame = requestAnimationFrame(() => {
			const intent: CaptureIntent = {
				id: crypto.randomUUID(),
				name: tab.title,
				take: async (signal) => {
					const { captureBeforeSend } = await import("./capture-before-send");
					return captureBeforeSend(tab, panelRef, signal);
				},
			};
			setSlots((previous) =>
				previous.has(key) ? previous : new Map(previous).set(key, intent),
			);
		});
		return () => cancelAnimationFrame(frame);
	}, [tab, key, pending, panelRef]);
	return {
		key,
		pending,
		item: slot ?? undefined,
		finish() {
			if (key) setSlots((previous) => new Map(previous).set(key, null));
		},
	};
}
export type PendingCapture = ReturnType<typeof useArtifactCapture>;

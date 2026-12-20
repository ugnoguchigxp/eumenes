import {
	artifactDefinitionV1,
	type Capabilities,
} from "../../domains/capabilities";
import type { CaptureRegistration } from "../../domains/conversation";
import type { SettingsService } from "../../domains/settings";
import type { ActionRequests } from "../../domains/tool-runtime";

/** The client can identify a screen, but cannot supply a description or an instruction. */
export function captureRegistration(
	capabilities: Capabilities,
	settings: SettingsService,
	actions: Pick<ActionRequests, "artifactsInTransaction"> | undefined,
): CaptureRegistration {
	return (db, capture) => {
		if (settings.inTransaction(db).revision !== capture.settingsRevision)
			return null;
		if ("panelKind" in capture)
			return {
				title: capture.panelKind === "markdown" ? "Markdown" : "OpenUI",
			};
		const id = capture.artifactRevisionId;
		const entry = actions
			?.artifactsInTransaction(db)
			.find((item) => item.artifactRevisionId === id);
		if (!entry || entry.automaticCapture === false) return null;
		const parsed = artifactDefinitionV1.safeParse(
			capabilities.documentInTransaction(db, id)?.document,
		);
		if (
			!parsed.success ||
			parsed.data.automaticCapture === false ||
			!parsed.data.variants.some((v) => v.id === capture.variantId)
		)
			return null;
		return {
			title: entry.title,
			...(parsed.data.launcher?.description
				? { description: parsed.data.launcher.description }
				: {}),
		};
	};
}

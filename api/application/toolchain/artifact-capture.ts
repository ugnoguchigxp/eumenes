import {
	artifactDefinitionV1,
	type Capabilities,
} from "../../domains/capabilities";
import type { CaptureRegistration } from "../../domains/conversation";
import type { SettingsService } from "../../domains/settings";

/** The client can identify a screen, but cannot supply a description or an instruction. */
export function captureRegistration(
	capabilities: Capabilities,
	settings: SettingsService,
): CaptureRegistration {
	return (db, capture) => {
		if (settings.inTransaction(db).revision !== capture.settingsRevision)
			return null;
		if ("panelKind" in capture)
			return {
				title: capture.panelKind === "markdown" ? "Markdown" : "OpenUI",
			};
		const id = capture.artifactRevisionId;
		const entry = capabilities
			.artifactsInTransaction(db)
			.find((item) => item.artifactRevisionId === id);
		if (!entry) return null;
		const parsed = artifactDefinitionV1.safeParse(
			capabilities.documentInTransaction(db, id)?.document,
		);
		if (
			!parsed.success ||
			!parsed.data.variants.some((v) => v.id === capture.variantId)
		)
			return null;
		return {
			title: entry.title,
			...(entry.launcher?.description
				? { description: entry.launcher.description }
				: {}),
		};
	};
}

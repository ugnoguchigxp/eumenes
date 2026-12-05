import { useMemo } from "react";
import type { Snapshot } from "./contracts";
import { ArtifactRenderer } from "./index";
import { type ArtifactRuntime, useArtifactRuntime } from "./runtime";
import {
	hasForm,
	savedFormSource,
	savedPreview,
	trialFormSource,
	trialPreview,
} from "./ui-studio-preview";

type Device = "desktop" | "mobile";

const trialMessage = "試用です。回答は保存されません。";

/** The draft or a saved work, rendered as a composition. */
export function StudioPreview({
	definition,
	saved,
	device,
}: {
	definition: unknown;
	saved: boolean;
	device: Device;
}) {
	const runtime = useArtifactRuntime();
	const savedForm = runtime.snapshot[savedFormSource];
	const prepared = useMemo(
		() =>
			saved
				? { definition: savedPreview(definition), form: null }
				: trialPreview(definition),
		[definition, saved],
	);
	const snapshot = useMemo<Snapshot>(
		() => ({
			...(prepared.form ? { [trialFormSource]: prepared.form } : {}),
			...(saved && savedForm ? { [savedFormSource]: savedForm } : {}),
		}),
		[prepared.form, saved, savedForm],
	);
	const previewRuntime = useMemo<ArtifactRuntime>(
		() => ({
			...runtime,
			snapshot,
			dispatch: (event) =>
				event.source === trialFormSource
					? Promise.resolve({ status: "accepted", message: trialMessage })
					: runtime.dispatch(event),
		}),
		[runtime, snapshot],
	);
	const text = useMemo(
		() => JSON.stringify(prepared.definition),
		[prepared.definition],
	);
	return (
		<div className={`aui-ui-preview-canvas aui-ui-preview-${device}`}>
			{saved && hasForm(definition) && !savedForm ? (
				<div className="aui-ui-preview-empty">
					<output>回答フォームを読み込んでいます</output>
				</div>
			) : (
				<ArtifactRenderer definition={text} runtime={previewRuntime} />
			)}
		</div>
	);
}

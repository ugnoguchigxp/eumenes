import { Renderer } from "./sdk";
import { Component, useMemo, useRef, type ReactNode } from "react";
import { definitionRequests, type Snapshot } from "./contracts";
import { compileLang, compileArtifact } from "./compiler";
import { artifactLibrary } from "./library";
import { ArtifactRuntimeContext, type ArtifactRuntime } from "./runtime";
export { compileArtifact, compileLang } from "./compiler";
export { artifactLibrary } from "./library";
export { tokenizeJsonLines } from "./json-tokens";
export * from "./contracts";
export type { ArtifactRuntime } from "./runtime";

function snapshotShapeKey(snapshot: Snapshot): string {
	return Object.entries(snapshot)
		.map(
			([key, value]) =>
				`${key}:${value?.kind ?? ""}:${value?.kind === "form" && value.submitForm ? 1 : 0}`,
		)
		.sort()
		.join("|");
}

class ArtifactBoundary extends Component<
	{ resetKey: string; children: ReactNode },
	{ failed: boolean; resetKey: string }
> {
	override state = { failed: false, resetKey: this.props.resetKey };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	static getDerivedStateFromProps(
		props: { resetKey: string },
		state: { resetKey: string },
	) {
		return props.resetKey === state.resetKey
			? null
			: { failed: false, resetKey: props.resetKey };
	}
	override render() {
		return this.state.failed ? (
			<p role="alert">
				このアーティファクトを表示できません。情報を更新して再試行してください。
			</p>
		) : (
			this.props.children
		);
	}
}

/** Host supplies validated Lang and authorized data. No SDK toolProvider is installed. */
export function ArtifactRenderer({
	lang,
	definition,
	runtime,
}: {
	lang?: string;
	definition?: string;
	runtime: ArtifactRuntime;
}) {
	const shapeKey = snapshotShapeKey(runtime.snapshot);
	const latestSnapshot = useRef(runtime.snapshot);
	latestSnapshot.current = runtime.snapshot;
	const validated = useMemo(() => {
		try {
			return definition !== undefined
				? compileArtifact(definition, latestSnapshot.current)
				: compileLang(lang ?? "", latestSnapshot.current);
		} catch {
			return null;
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps -- checkSource depends only on source kinds/submitForm encoded in shapeKey
	}, [lang, definition, shapeKey]);
	if (!validated)
		return (
			<p role="alert">この表示の定義または参照データを確認してください。</p>
		);
	const revisions = definitionRequests(validated.request)
		.map((r) => runtime.snapshot[r.source ?? ""]?.revision ?? 0)
		.join(":");
	return (
		<ArtifactRuntimeContext.Provider value={runtime}>
			<ArtifactBoundary resetKey={`${validated.lang}:${revisions}`}>
				<div className="artifact-ui" data-view={validated.request.view}>
					<Renderer
						response={validated.lang}
						library={artifactLibrary}
						isStreaming={false}
						publishObservability={false}
					/>
				</div>
			</ArtifactBoundary>
		</ArtifactRuntimeContext.Provider>
	);
}

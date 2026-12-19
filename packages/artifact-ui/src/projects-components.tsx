import { useArtifactRuntime } from "./runtime";

export function ProjectsWorkspaceView() {
	const render = useArtifactRuntime().hostViews?.["projects-workspace"];
	return render ? <>{render()}</> : <p>プロジェクトを表示できません。</p>;
}

export function ProjectDocumentView() {
	const render = useArtifactRuntime().hostViews?.["project-document"];
	return render ? <>{render()}</> : <p>案件文書を表示できません。</p>;
}

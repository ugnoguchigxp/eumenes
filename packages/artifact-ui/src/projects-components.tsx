import { useArtifactRuntime } from "./runtime";

export function ProjectsWorkspaceView() {
	const render = useArtifactRuntime().hostViews?.["projects-workspace"];
	return render ? <>{render()}</> : <p>プロジェクトを表示できません。</p>;
}

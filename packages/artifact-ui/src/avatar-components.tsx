import type { ArtifactRequest } from "./contracts";

/** The frozen display definitions can still show that their preview has been retired. */
export function AvatarMotionLabView({ request }: { request: ArtifactRequest }) {
	return (
		<section
			className="aui-avatar-motion-lab"
			aria-label={request.title ?? "光の精霊の動作試写"}
		>
			<p>この画面では光の精霊の試写を利用できません。</p>
		</section>
	);
}

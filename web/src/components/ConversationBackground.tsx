import { lazy, Suspense } from "react";
import type {
	BackgroundKind,
	Settings,
} from "../../../api/domains/settings/contracts";
import type { EumenesClient } from "../../../client";
import type { AvatarCue } from "../domains/avatar";
import type {
	AvatarBackdrop,
	AvatarTheme,
} from "./domains/conversation/AvatarStage";
import type { AvatarWardrobe } from "./domains/conversation/AvatarViewControls";
import type { FigureShader } from "./domains/conversation/themeShading";
import { ErrorBoundary } from "./ErrorBoundary";

const GlbAvatarBackground = lazy(
	() => import("./domains/conversation/GlbAvatarBackground"),
);

const MonitoredSpatialBackground = lazy(
	() => import("./MonitoredSpatialBackground"),
);

type BackgroundSource =
	| { kind: "spatial"; client: EumenesClient }
	| { kind: Exclude<BackgroundKind, "spatial">; client?: EumenesClient };

/** Only the selected background is mounted; switching never owns conversation/audio. */
export function ConversationBackground(
	props: BackgroundSource & {
		general?: Settings["general"];
		/** Background mode: the chat is hidden and the background takes pointer input. */
		interactive?: boolean;
		/** The saved image behind the selected avatar. */
		backdrop?: AvatarBackdrop;
		/** What moves behind the selected avatar; Spatial has no such theme. */
		theme?: AvatarTheme;
		/** What the selected avatar wears. */
		wardrobe?: AvatarWardrobe;
		/** What the selected avatar is drawn in. */
		shader?: FigureShader;
		active: boolean;
		cue?: AvatarCue | null;
		phase?: "neutral" | "listening" | "thinking";
	},
) {
	if (!props.active) return null;
	const { interactive = false } = props;
	if (props.kind === "spatial")
		return (
			<ErrorBoundary label="background">
				<Suspense fallback={null}>
					<MonitoredSpatialBackground
						client={props.client}
						general={props.general}
						interactive={interactive}
					/>
				</Suspense>
			</ErrorBoundary>
		);
	return (
		<ErrorBoundary label="avatar" key={props.kind}>
			<Suspense fallback={null}>
				<GlbAvatarBackground
					active
					kind={props.kind}
					interactive={interactive}
					backdrop={props.backdrop}
					theme={props.theme}
					wardrobe={props.wardrobe}
					shader={props.shader}
					phase={props.phase}
					cue={props.cue}
				/>
			</Suspense>
		</ErrorBoundary>
	);
}

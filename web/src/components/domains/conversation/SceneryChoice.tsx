import type { AvatarThemeKind, SnowGlobeView } from "../../../domains/avatar";
import type { AvatarTheme } from "./AvatarStage";
import { FlightControls } from "./FlightControls";
import { SnowGlobeControls } from "./SnowGlobeControls";
import { SubmarineControls } from "./SubmarineControls";
import { TrainControls } from "./TrainControls";

/** The chosen scene's own options, where it has any. */
export function SceneryChoice({
	theme,
	globe,
	onGlobeChange,
}: {
	theme: AvatarTheme;
	globe: SnowGlobeView;
	onGlobeChange(patch: Partial<SnowGlobeView>): void;
}) {
	const { kind } = theme;
	if (kind === "snow-globe")
		return <SnowGlobeControls view={globe} onChange={onGlobeChange} />;
	if (kind === "ai-lab" && theme.aiLab && theme.onAiLab)
		return (
			<TrainControls
				name="AI研究室"
				choice={theme.aiLab}
				onChange={theme.onAiLab}
				onReset={() => theme.onAiLabReset?.()}
				error={theme.aiLabError}
			/>
		);
	if (kind === "train" && theme.train && theme.onTrain)
		return (
			<TrainControls
				choice={theme.train}
				onChange={theme.onTrain}
				onReset={() => theme.onTrainReset?.()}
				error={theme.trainError}
			/>
		);
	if (kind === "submarine" && theme.submarine && theme.onSubmarine)
		return (
			<SubmarineControls
				choice={theme.submarine}
				onChange={theme.onSubmarine}
				onReset={() => theme.onSubmarineReset?.()}
				error={theme.submarineError}
			/>
		);
	if (kind === "flight" && theme.flight && theme.onFlight)
		return (
			<FlightControls
				choice={theme.flight}
				onChange={theme.onFlight}
				onReset={() => theme.onFlightReset?.()}
				error={theme.flightError}
			/>
		);
	if (kind === "walk" && theme.walk && theme.onWalk)
		return (
			<TrainControls
				name="散歩"
				walk
				choice={theme.walk}
				onChange={theme.onWalk}
				onReset={() => theme.onWalkReset?.()}
				error={theme.walkError}
			/>
		);
	return null;
}

/** The selected full-area scene, if any. */
export const sceneryOf = (kind?: AvatarThemeKind) =>
	kind === "space" ||
	kind === "train" ||
	kind === "snow-globe" ||
	kind === "submarine" ||
	kind === "ai-lab" ||
	kind === "walk" ||
	kind === "flight"
		? kind
		: null;

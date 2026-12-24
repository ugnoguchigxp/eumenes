import type { AvatarThemeKind } from "../../../domains/avatar";
import type { AvatarTheme } from "./AvatarStage";
import { FlightControls } from "./FlightControls";
import { SubmarineControls } from "./SubmarineControls";
import { TrainControls } from "./TrainControls";

/** The chosen scene's own options, where it has any. */
export function SceneryChoice({ theme }: { theme: AvatarTheme }) {
	const { kind } = theme;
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
				onAgain={theme.onWalkAgain}
				error={theme.walkError}
			/>
		);
	return null;
}

/** The selected full-area scene, if any. */
export const sceneryOf = (kind?: AvatarThemeKind) =>
	kind === "space" ||
	kind === "train" ||
	kind === "submarine" ||
	kind === "walk" ||
	kind === "flight"
		? kind
		: null;

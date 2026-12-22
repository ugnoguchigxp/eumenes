export { deliveryAvatarCue, type AvatarCue } from "./contracts";
export {
	GLB_YAW_MAX,
	defaultAvatarView,
	readAvatarView,
	saveAvatarView,
	type AvatarView,
} from "./view";
export {
	GLB_CHEST_UP_ZOOM,
	GLB_ZOOM_MAX,
	frameGlbFigure,
	type GlbFigure,
} from "./framing";
export {
	createRibbons,
	ribbonStrengths,
	type RibbonStrength,
	type Ribbons,
} from "./ribbons";
export { drawingRatio } from "./pixels";
export type { FlightFrame } from "./space/flight";
export { createSpace, type Space } from "./space";
export { solveBridge, type Bridge } from "./bridge";
export { createTrain, type Train } from "./train";
export { createSubmarine, type Submarine } from "./submarine";
export { createAiLab, type AiLab } from "./ai-lab";
export type { LabFrame } from "./ai-lab/scene";
export { createWalk, type Walk } from "./walk";
export {
	defaultWalkChoice,
	walkLands,
	walkPaces,
	walkSeasons,
	walkTimes,
	walkWeathers,
	type WalkChoice,
	type WalkLand,
	type WalkPace,
} from "./walk/environment";
export { createAerial, type Aerial } from "./flight";
export {
	defaultFlightChoice,
	flightLands,
	flightTimes,
	type FlightChoice,
	type FlightLand,
} from "./flight/environment";
export {
	defaultSceneryChoice,
	scenerySeasons,
	sceneryTimes,
	sceneryWeathers,
	type SceneryChoice,
	type ScenerySeason,
	type SceneryTime,
	type SceneryWeather,
} from "./climate/choice";
export {
	defaultTrainChoice,
	trainLandscapes,
	type TrainChoice,
	type TrainLandscape,
} from "./train/environment";
export {
	defaultSubmarineChoice,
	submarineSights,
	submarineTimes,
	submarineWaters,
	type SubmarineChoice,
	type SubmarineSight,
	type SubmarineWater,
} from "./submarine/environment";
export {
	createSnowGlobe,
	readSnowGlobeView,
	saveSnowGlobeView,
	snowGlobeSeasons,
	type SnowGlobeView,
} from "./snow-globe";
/** One backdrop at a time. The image and colour remain independent of this choice. */
export const avatarThemes = [
	"none",
	"ribbons",
	"space",
	"train",
	"snow-globe",
	"submarine",
	"walk",
	"ai-lab",
	"flight",
] as const;
export type AvatarThemeKind = (typeof avatarThemes)[number];
export const loadGlbMotions = () => import("./glb/motion");
export type { AvatarGait } from "./glb/gait";

/** The avatar drawing area's `#rrggbb` colour (kept in the settings); null keeps the built-in gradient. */
export type AvatarBackground = string | null;

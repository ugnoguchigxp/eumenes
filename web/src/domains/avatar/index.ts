export { type AvatarCue } from "./contracts";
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
export { createRibbons, type RibbonStrength, type Ribbons } from "./ribbons";
export { drawingRatio } from "@eumenes/backdrops/parts/pixels";
export {
	createSpace,
	solveBridge,
	type Bridge,
	type FlightFrame,
	type Space,
} from "@eumenes/backdrops/themes/space";
export {
	createAiLab,
	type AiLab,
	type LabFrame,
} from "@eumenes/backdrops/themes/ai-lab";
export {
	createWalk,
	defaultWalkChoice,
	walkLands,
	walkPaces,
	type Walk,
	type WalkChoice,
	type WalkLand,
	type WalkPace,
} from "@eumenes/backdrops/themes/walk";
export {
	createAerial,
	defaultFlightChoice,
	flightLands,
	flightTimes,
	type Aerial,
	type FlightChoice,
	type FlightLand,
} from "@eumenes/backdrops/themes/flight";
export {
	defaultSceneryChoice,
	scenerySeasons,
	sceneryTimes,
	sceneryWeathers,
	type SceneryChoice,
	type ScenerySeason,
	type SceneryTime,
	type SceneryWeather,
} from "@eumenes/backdrops/parts/climate/choice";
export {
	createTrain,
	defaultTrainChoice,
	trainLandscapes,
	type Train,
	type TrainChoice,
	type TrainLandscape,
} from "@eumenes/backdrops/themes/train";
export {
	createSubmarine,
	defaultSubmarineChoice,
	submarineSights,
	submarineTimes,
	submarineWaters,
	type Submarine,
	type SubmarineChoice,
	type SubmarineSight,
	type SubmarineWater,
} from "@eumenes/backdrops/themes/submarine";
export {
	createSnowGlobe,
	readSnowGlobeView,
	saveSnowGlobeView,
	snowGlobeSeasons,
	type SnowGlobeView,
} from "@eumenes/backdrops/themes/snow-globe";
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
export { type Vision as AvatarVision } from "@eumenes/backdrops/parts/vision/kinds";
/** What the maid can wear. All but her own dress are separate files put over `maid.glb`. */
export const avatarOutfits = [
	{ id: "maid", label: "メイド服" },
	{ id: "knit", label: "ニット", file: "/avatars/maid-knit.glb" },
	{ id: "duffle", label: "ダッフルコート", file: "/avatars/maid-duffle.glb" },
] as const;
export type AvatarOutfit = (typeof avatarOutfits)[number]["id"];
export const loadGlbMotions = () => import("./glb/motion");
export type { AvatarGait } from "./glb/gait";

/** The avatar drawing area's `#rrggbb` colour (kept in the settings); null keeps the built-in gradient. */
export type AvatarBackground = string | null;

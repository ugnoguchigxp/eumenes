import {
	defaultSceneryChoice,
	type SceneryChoice,
} from "../../parts/climate/choice";

/** What the train passes through: any landscape in turn, or one kind all the way. */
export const trainLandscapes = [
	"auto",
	"city",
	"suburb",
	"mountains",
	"fields",
	"sea",
	"industry",
] as const;
export type TrainLandscape = (typeof trainLandscapes)[number];
/** What the passenger chose for the window: the time, season and weather, and the landscape. */
export type TrainChoice = SceneryChoice & {
	landscape: TrainLandscape;
};
export const defaultTrainChoice: TrainChoice = {
	...defaultSceneryChoice,
	landscape: "auto",
};

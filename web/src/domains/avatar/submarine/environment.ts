import { trainTimes, type TrainTime } from "../train/environment";
import { sightKinds, type SightKind } from "./journey";

/**
 * What the passenger chose for the submarine's window: the time of day its light and sky are
 * held at (`auto` follows the device's clock), the sight every dive goes to (`auto`: each in
 * turn), and how clear the water is. Saved with the other general settings.
 */
export const submarineTimes = trainTimes;
export const submarineSights = ["auto", ...sightKinds] as const;
export const submarineWaters = ["clear", "normal", "murky"] as const;
export type SubmarineSight = "auto" | SightKind;
export type SubmarineWater = (typeof submarineWaters)[number];
export type SubmarineChoice = {
	time: TrainTime;
	sight: SubmarineSight;
	water: SubmarineWater;
};
/** The device's time, each sight in turn, and the water as it is. */
export const defaultSubmarineChoice: SubmarineChoice = {
	time: "auto",
	sight: "auto",
	water: "normal",
};
/** How far one sees, against the water as it is. */
export const clarity: Record<SubmarineWater, number> = {
	clear: 1.45,
	normal: 1,
	murky: 0.7,
};

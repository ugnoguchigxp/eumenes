/**
 * For tests that put a figure before a backdrop: what makes the figure's side of a theme go without
 * drawing it. Nothing a page shows may read this.
 */
export {
	BOW,
	DECK_WIDEST,
	SEAT_TARGET,
	deckOutline,
	deckShape,
	usualBridge,
} from "./themes/space/bridge";
export { project, ray } from "./themes/space/camera";
export { createVoyage, jump } from "./themes/space/voyage";
export { createJourney } from "./themes/submarine/journey";
export { shoalsMet } from "./themes/submarine/shoal/plan";
export { createRoad } from "./themes/walk/road";
export { createWalker } from "./themes/walk/walker";
export { countryWay } from "./themes/walk/way";
export { createWorld } from "./themes/walk/world";

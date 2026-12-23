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
export { createLand } from "./themes/walk/nature/land";
export { createRoute } from "./themes/walk/nature/route";
export { natureWay } from "./themes/walk/nature/way";
export { createWalker } from "./themes/walk/walker";

import { fetchProps, type PropShapes } from "../megacity/load";
import type { PropName } from "./props";

const files: Record<PropName, URL> = {
	barrel: new URL("./assets/barrel.glb?no-inline", import.meta.url),
	chest: new URL("./assets/chest.glb?no-inline", import.meta.url),
	topiary: new URL("./assets/topiary.glb?no-inline", import.meta.url),
	trough: new URL("./assets/trough.glb?no-inline", import.meta.url),
	bench: new URL("./assets/bench.glb?no-inline", import.meta.url),
	cafetable: new URL("./assets/cafetable.glb?no-inline", import.meta.url),
	cafechair: new URL("./assets/cafechair.glb?no-inline", import.meta.url),
	hydrant: new URL("./assets/hydrant.glb?no-inline", import.meta.url),
	postbox: new URL("./assets/postbox.glb?no-inline", import.meta.url),
	pump: new URL("./assets/pump.glb?no-inline", import.meta.url),
	balustrade: new URL("./assets/balustrade.glb?no-inline", import.meta.url),
	entrance: new URL("./assets/entrance.glb?no-inline", import.meta.url),
	mooring: new URL("./assets/mooring.glb?no-inline", import.meta.url),
};
export type TownShapes = PropShapes<PropName>;

/** Fetches the town's props. The caller disposes of the shapes. */
export const loadTownProps = () => fetchProps(files);

import { fetchProps, loadProps, type PropShapes } from "../megacity/load";
import type { RingProp } from "./props";

const files: Record<RingProp, URL> = {
	lettuce: new URL("./assets/lettuce.glb?no-inline", import.meta.url),
	chard: new URL("./assets/chard.glb?no-inline", import.meta.url),
	tomato: new URL("./assets/tomato.glb?no-inline", import.meta.url),
	bean: new URL("./assets/bean.glb?no-inline", import.meta.url),
	reactor: new URL("./assets/reactor.glb?no-inline", import.meta.url),
	trail: new URL("./assets/trail.glb?no-inline", import.meta.url),
	cart: new URL("./assets/cart.glb?no-inline", import.meta.url),
	lantern: new URL("./assets/lantern.glb?no-inline", import.meta.url),
	scanner: new URL("./assets/scanner.glb?no-inline", import.meta.url),
	stretcher: new URL("./assets/stretcher.glb?no-inline", import.meta.url),
	circulator: new URL("./assets/circulator.glb?no-inline", import.meta.url),
	terminal: new URL("./assets/terminal.glb?no-inline", import.meta.url),
	extinguisher: new URL("./assets/extinguisher.glb?no-inline", import.meta.url),
	workpiece: new URL("./assets/workpiece.glb?no-inline", import.meta.url),
	shrub: new URL("./assets/shrub.glb?no-inline", import.meta.url),
	blossom: new URL("./assets/blossom.glb?no-inline", import.meta.url),
	rockery: new URL("./assets/rockery.glb?no-inline", import.meta.url),
	ringmodel: new URL("./assets/ringmodel.glb?no-inline", import.meta.url),
	shipmodel: new URL("./assets/shipmodel.glb?no-inline", import.meta.url),
	buoymodel: new URL("./assets/buoymodel.glb?no-inline", import.meta.url),
};
export type RingShapes = Awaited<ReturnType<typeof loadProps>> &
	PropShapes<RingProp>;

/** Fetches the ring's own props and those it has from the city. The caller disposes of the shapes. */
export async function loadRingProps(): Promise<RingShapes> {
	const [city, own] = await Promise.all([loadProps(), fetchProps(files)]);
	return { ...city, ...own };
}

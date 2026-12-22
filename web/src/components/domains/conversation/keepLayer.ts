/**
 * One layer drawn behind the model in a canvas of its own. It is made when first drawn,
 * made again a few times after its context was lost, and never takes the model's loop down.
 */
export function keepLayer<
	Layer extends { readonly lost: boolean; dispose(): void },
>(
	make: () => Layer | null,
	/** The layer is gone and whatever it lent the model goes with it. */
	gone: () => void = () => {},
) {
	// undefined: not made (another theme is chosen); null: this browser cannot draw it.
	let layer: Layer | null | undefined;
	let remade = 0;
	let drawnSince = 0;
	const drop = () => {
		if (layer) gone();
		layer?.dispose();
		layer = undefined;
	};
	return {
		get made() {
			return layer ?? undefined;
		},
		drop,
		/** `paint` draws one frame and says whether the layer is still changing. */
		draw(paint: (layer: Layer) => boolean) {
			try {
				// A lost context does not come back to its canvas: make the layer again, a few times at most.
				if (layer?.lost) {
					drop();
					if (++remade > 3) layer = null;
				}
				if (layer === undefined) {
					drawnSince = 0;
					layer = make();
				}
				if (!layer) return false;
				// A layer that has drawn for a while is healthy: an old loss no longer counts against it.
				if (++drawnSince > 240) remade = 0;
				return paint(layer);
			} catch {
				gone();
				layer?.dispose();
				layer = null;
				return false;
			}
		},
	};
}

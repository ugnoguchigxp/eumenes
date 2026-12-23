import { useCallback, useEffect, useRef } from "react";

type Model = { canvas: HTMLCanvasElement; dispose(): void };
/** `before` is the figure that stands there now and that the new one takes the place of. */
type Make<M> = (
	host: HTMLElement,
	signal: AbortSignal,
	before?: M,
) => Promise<M>;

/**
 * The figure on the stage. Another one (the same figure in other clothes) takes its place only once
 * it is ready to be drawn; until then the one before it stays.
 */
export function keepModel<M extends Model>(
	host: HTMLElement,
	lost: (event: Event) => void,
) {
	let made: M | undefined;
	// What a model still loads for itself ends with it.
	let life: AbortController | undefined;
	let coming: AbortController | undefined;
	const leave = () => {
		life?.abort();
		made?.canvas.removeEventListener("webglcontextlost", lost);
		made?.dispose();
		made = undefined;
	};
	return {
		get made() {
			return made;
		},
		drop() {
			coming?.abort();
			leave();
		},
		/** Says whether the new one stands on the stage: false if it was given up meanwhile. */
		async bring(make: Make<M>) {
			coming?.abort();
			const own = new AbortController();
			coming = own;
			try {
				const next = await make(host, own.signal, made);
				if (own.signal.aborted) {
					next.dispose();
					return false;
				}
				leave();
				coming = undefined;
				life = own;
				made = next;
				next.canvas.addEventListener("webglcontextlost", lost);
				return true;
			} catch (error) {
				if (own.signal.aborted) return false;
				throw error;
			}
		},
	};
}

/**
 * Follows what makes the figure. Another maker for the same kind of figure is the same one in other
 * clothes: the stage changes only the figure and keeps the rest. The callback is told the maker of
 * now and each one after it, until what is given back is called.
 */
export function useMaker<M>(make: Make<M>) {
	const now = useRef(make);
	const told = useRef<((make: Make<M>) => void) | undefined>(undefined);
	useEffect(() => {
		now.current = make;
		told.current?.(make);
	}, [make]);
	return useCallback((tell: (make: Make<M>) => void) => {
		told.current = tell;
		tell(now.current);
		return () => {
			told.current = undefined;
		};
	}, []);
}

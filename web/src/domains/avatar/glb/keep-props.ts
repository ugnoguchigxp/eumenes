import type { WebGLRenderer } from "three";
import {
	disposeObject,
	parseEmbeddedGlb,
} from "../../../components/domains/glb-scene";
import type { FlightAsset } from "./flight-rig";

/** What props are drawn as; `Place` is how they stand in the picture. */
export type Props<Frame, Place> = {
	/** Has made what a shading needs of them. */
	prepare(shading: string): Promise<void>;
	draw(
		renderer: WebGLRenderer,
		frame: Frame,
		place: Place,
		shading: string | undefined,
		pulse: number,
	): void;
	dispose(): void;
};

/** Has the programs of what `draw` draws made before the props are first shown, and the shading. */
export type PrepareProps<Place> = (
	draw: (
		renderer: WebGLRenderer,
		place: Place,
		shading: string | undefined,
	) => void,
	shade: (shading: string) => Promise<void>,
) => Promise<unknown>;

/** Accessory GLBs live only while a frame is asked for. The figure works without them too. */
export function keepProps<Frame, Place>(
	names: readonly string[],
	make: (models: FlightAsset[]) => Props<Frame, Place>,
	prepare: PrepareProps<Place> = async () => {},
) {
	let controller: AbortController | undefined;
	let props: Props<Frame, Place> | undefined;
	let frame: Frame | undefined;
	let missing = false;
	let shown = false;
	const models = new Set<FlightAsset>();
	function release() {
		controller?.abort();
		controller = undefined;
		shown = false;
		props?.dispose();
		props = undefined;
		for (const model of models) disposeObject(model.scene);
		models.clear();
	}
	async function load(name: string, signal: AbortSignal) {
		const response = await fetch("/avatars/" + name + ".glb", { signal });
		if (!response.ok) throw new Error("Avatar prop unavailable: " + name);
		const bytes = await response.arrayBuffer();
		signal.throwIfAborted();
		const model = await parseEmbeddedGlb(bytes);
		if (signal.aborted) {
			disposeObject(model.scene);
			signal.throwIfAborted();
		}
		models.add(model);
		return model;
	}
	return {
		get active() {
			return shown;
		},
		/** The props could not be loaded: the figure stands without them. */
		get missing() {
			return missing;
		},
		/** Has made what a shading needs of the props, if they are there. */
		async prepare(shading: string) {
			await props?.prepare(shading);
		},
		/** Settles once the props asked for are there, or cannot be. */
		async ask(next: Frame | undefined, redraw: () => void) {
			const previous = frame;
			frame = next;
			if (!next) {
				if (previous) release();
				missing = false;
				return;
			}
			// Request once on entry, even when a prop is unavailable.
			if (previous) return;
			controller = new AbortController();
			const { signal } = controller;
			await Promise.all(names.map((name) => load(name, signal)))
				.then(async (loaded) => {
					if (signal.aborted) return;
					const made = (props = make(loaded));
					await prepare((renderer, place, shading) => {
						if (!signal.aborted) made.draw(renderer, next, place, shading, 0);
					}, made.prepare);
					if (signal.aborted) return;
					shown = true;
					redraw();
				})
				.catch(() => {
					if (signal.aborted) return;
					release();
					missing = true;
					redraw();
				});
		},
		draw(
			renderer: WebGLRenderer,
			place: Place,
			shading: string | undefined,
			pulse: number,
		) {
			if (frame) props?.draw(renderer, frame, place, shading, pulse);
		},
		dispose() {
			frame = undefined;
			release();
		},
	};
}

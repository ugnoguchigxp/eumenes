import { useState } from "react";
import {
	readAvatarView,
	type AvatarThemeKind,
	type AvatarView,
	type AvatarVision,
	type FlightFrame,
} from "../../../domains/avatar";
import type { AvatarShaderOption } from "../../../domains/avatar-shader-core/contracts";

/** How a theme shows the figure. */
export type Projection = {
	/** In place of the viewer's saved shading; null: the saved one. */
	shading: string | null;
	/** Whether the hologram's projector stands under it. */
	projector: boolean;
};

/**
 * The viewer's own view of the figure, and how it is shaded in the theme behind it: under the sea,
 * and aboard the ship of the voyage, it is a hologram until another shading is chosen there. That
 * choice ends with the theme: it is not saved, and the saved one of the other themes stays.
 */
export function useFigureView(
	kind: "glb-batler" | "glb-maid",
	shaders: readonly AvatarShaderOption[] | undefined,
	theme: AvatarThemeKind | undefined,
) {
	const [view, setView] = useState(() =>
		readAvatarView(
			kind,
			shaders?.map((shader) => shader.id),
		),
	);
	const [own, setOwn] = useState<{
		theme: AvatarThemeKind | undefined;
		shading: string;
	} | null>(null);
	if (own && own.theme !== theme) setOwn(null);
	if (theme !== "submarine" && !(theme === "space" && kind === "glb-maid"))
		return { view, themed: null, shown: view, change: setView };
	const themed = own?.theme === theme ? own.shading : "hologram";
	return {
		view,
		themed,
		/** The view with the shading the figure has now, for the controls. */
		shown: { ...view, shading: themed },
		change({ shading, ...next }: AvatarView) {
			if (shading && shading !== themed) setOwn({ theme, shading });
			setView(view.shading ? { ...next, shading: view.shading } : next);
		},
	};
}

/** What of a figure's look the stage asks for; `redraw` is called once it can be shown. */
export type AskedFigure = {
	setFlight?(frame: FlightFrame | undefined, redraw: () => void): void;
	/** Shows the figure as the theme asks, its projector once that is there; after `setFlight`. */
	setProjection?(projection: Projection, redraw: () => void): void;
	/** Draws the figure in a vision, whatever shading is chosen. */
	setVision?(vision: AvatarVision, redraw: () => void): void;
};

/** How the figure was last asked to look: aboard its ship, as the theme shows it, in a vision. */
export function keepLook(
	latest: () => {
		scenery: string | null;
		themed: string | null;
		vision: AvatarVision;
		view: AvatarView;
	},
) {
	let projected: Projection = { shading: null, projector: false };
	let envisioned: AvatarVision = "none";
	/** The themes where a hologram stands over its projector are these two. */
	const projection = (): Projection => {
		const { scenery, themed, view } = latest();
		return {
			shading: themed,
			projector:
				(scenery === "space" || scenery === "submarine") &&
				(themed ?? view.shading) === "hologram",
		};
	};
	return {
		projection,
		ask(
			model: AskedFigure,
			flight: FlightFrame | undefined,
			redraw: () => void,
		) {
			model.setFlight?.(flight, redraw);
			projected = projection();
			model.setProjection?.(projected, redraw);
			envisioned = latest().vision;
			model.setVision?.(envisioned, redraw);
		},
		/** Whether a still figure has to be drawn anew for what is chosen now. */
		changed(model: AskedFigure, flying: boolean) {
			const { scenery, vision } = latest();
			const { shading, projector } = projection();
			return (
				(!!model.setVision && envisioned !== vision) ||
				(!!model.setFlight && (scenery === "space" || flying)) ||
				(!!model.setProjection &&
					(projected.shading !== shading || projected.projector !== projector))
			);
		},
	};
}

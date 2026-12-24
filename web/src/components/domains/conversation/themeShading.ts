import { useMemo, useState } from "react";
import {
	readAvatarView,
	type AvatarThemeKind,
	type AvatarVision,
	type FigureView,
	type FlightFrame,
} from "../../../domains/avatar";
import {
	DEFAULT_AVATAR_SHADER_ID,
	type AvatarShaderId,
	type AvatarShaderOption,
} from "../../../domains/avatar-shader-core/contracts";
import type { FigureVision } from "../../../domains/avatar-shader-vision";

/** How a theme shows the figure. */
export type Projection = {
	/** In place of the viewer's own shading; null: that one. */
	shading: string | null;
	/** Whether the hologram's projector stands under it. */
	projector: boolean;
};

/** One of the looks to choose for the figure. */
export type FigureShaderOption = AvatarShaderOption & {
	/** It is this vision, made ready before it is shown; absent: a shading that shows at once. */
	vision?: FigureVision;
};

/** The look chosen for the figure, whichever theme is behind it, and the operation that changes it. */
export type FigureShader = {
	chosen: AvatarShaderId;
	onChoose(id: AvatarShaderId): void;
	/** Why the last choice was not saved. */
	error?: string | null;
};

/**
 * The viewer's own view of the figure, and how it is drawn before the theme behind it. Under the
 * sea, and aboard the ship of the voyage, a figure left as it is becomes a hologram; "standard"
 * chosen there keeps it as it is until the theme changes.
 */
export function useFigureView(
	kind: "glb-batler" | "glb-maid",
	options: readonly FigureShaderOption[] | undefined,
	shader: FigureShader | undefined,
	theme: { kind: AvatarThemeKind; vision?: AvatarVision } | undefined,
) {
	const [framing, change] = useState(() => readAvatarView(kind));
	/** The theme in which "standard" was chosen. */
	const [plain, setPlain] = useState<AvatarThemeKind | null>(null);
	const scene = theme?.kind ?? "none";
	if (plain && plain !== scene) setPlain(null);
	const option = options?.find(({ id }) => id === shader?.chosen);
	const chosen = option?.id ?? DEFAULT_AVATAR_SHADER_ID;
	const projected =
		(scene === "submarine" || (scene === "space" && kind === "glb-maid")) &&
		(chosen === "hologram" ||
			(chosen === DEFAULT_AVATAR_SHADER_ID && plain !== scene));
	// Of a vision, the look before it is kept until it is ready: it has no shading to show meanwhile.
	const shading =
		!option || option.vision
			? undefined
			: projected
				? DEFAULT_AVATAR_SHADER_ID
				: chosen;
	const view = useMemo<FigureView>(
		() => (shading ? { ...framing, shading } : framing),
		[framing, shading],
	);
	/** Before a manga's page, the manga figure is set apart by a white rim: a vision of its own. */
	const rimmed =
		chosen === "manga" && scene !== "none" && theme?.vision === "manga";
	const vision: FigureVision | "none" =
		option?.vision ?? (rimmed ? "manga" : "none");
	return {
		framing,
		view,
		change,
		/** In place of the shading of the view; null: none. */
		themed: projected ? "hologram" : null,
		vision,
		/** For the controls; absent: nothing to choose. */
		choice:
			shader && options
				? {
						options,
						shown: projected ? "hologram" : chosen,
						error: shader.error,
						onChoose(id: AvatarShaderId) {
							setPlain(id === DEFAULT_AVATAR_SHADER_ID ? scene : null);
							shader.onChoose(id);
						},
					}
				: undefined,
	};
}

/** What of a figure's look the stage asks for; `redraw` is called once it can be shown. */
export type AskedFigure = {
	setFlight?(frame: FlightFrame | undefined, redraw: () => void): void;
	/** Shows the figure as the theme asks, its projector once that is there; after the other two. */
	setProjection?(projection: Projection, redraw: () => void): void;
	/** Draws the figure in a vision, whatever shading is chosen. */
	setVision?(vision: FigureVision | "none", redraw: () => void): void;
};

/** How the figure was last asked to look: aboard its ship, as the theme shows it, in a vision. */
export function keepLook(
	latest: () => {
		scenery: string | null;
		themed: string | null;
		figureVision: FigureVision | "none";
		view: FigureView;
	},
) {
	let projected: Projection = { shading: null, projector: false };
	let envisioned: FigureVision | "none" = "none";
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
			// Before the projection: a projector waits for the vision that takes it away.
			envisioned = latest().figureVision;
			model.setVision?.(envisioned, redraw);
			projected = projection();
			model.setProjection?.(projected, redraw);
		},
		/** Whether a still figure has to be drawn anew for what is chosen now. */
		changed(model: AskedFigure, flying: boolean) {
			const { scenery, figureVision } = latest();
			const { shading, projector } = projection();
			return (
				(!!model.setVision && envisioned !== figureVision) ||
				(!!model.setFlight && (scenery === "space" || flying)) ||
				(!!model.setProjection &&
					(projected.shading !== shading || projected.projector !== projector))
			);
		},
	};
}

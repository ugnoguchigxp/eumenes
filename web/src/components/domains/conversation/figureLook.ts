import type { WebGLRenderer } from "three";
import {
	defaultAvatarView,
	type AvatarView,
	type AvatarVision,
	type Bridge,
} from "../../../domains/avatar";
import type { AvatarShadingController } from "../../../domains/avatar-shader-core";
import {
	visionShaderId,
	type FigureVision,
} from "../../../domains/avatar-shader-vision";

type DrawShip = (
	renderer: WebGLRenderer,
	light: ArrayLike<number>,
	shading: string | undefined,
	bridge: Bridge,
) => void;

/**
 * Which shading the figure and its ship are drawn with: the viewer's own choice, unless a vision or
 * the craft asks for another. The look before it stays until the next one can be shown at once.
 */
export function createFigureLook({
	gl,
	signal,
	setShading,
	flight,
	compileAhead,
	paint,
	light,
	bridgeFor,
}: {
	gl: WebGLRenderer;
	signal: AbortSignal;
	setShading: AvatarShadingController;
	/** The ship of the voyage, for the figure that has one. */
	flight?: {
		readonly active: boolean;
		prepare(shading: string): Promise<void>;
		draw(...args: [...Parameters<DrawShip>, pulse: number]): void;
	};
	compileAhead(renderer: WebGLRenderer, paint: () => void): Promise<unknown>;
	/** Draws the figure once with the shading now set. */
	paint(): void;
	/** What the theme behind lends the ship. */
	light(): ArrayLike<number>;
	bridgeFor(view: AvatarView): Bridge;
}) {
	let seen = defaultAvatarView;
	/** The figure's own vision: asked for, and shown. */
	let asked: FigureVision | "none" = "none";
	let shown: FigureVision | "none" = "none";
	/** A hologram whatever the viewer's own choice of shading: asked for, and ready to be shown. */
	let projected = false;
	let projector: "none" | "warming" | "ready" = "none";
	const shadingOf = (view: AvatarView): string | undefined =>
		shown === "none" ? view.shading : visionShaderId(shown);
	const rehearseFigure = (shading: string | undefined) => {
		setShading(shading);
		paint();
		setShading(shadingOf(seen));
	};
	return {
		/** The ship's shading. */
		shadingOf,
		/** The figure's shading in this view; the pilot of the ship is a hologram. */
		figure(view: AvatarView, aboard: boolean) {
			seen = view;
			return setShading.resolve(
				shown === "none" && (aboard || (projected && projector === "ready"))
					? "hologram"
					: shadingOf(view),
			);
		},
		/** The cockpit and the hologram appear together, and only once nothing has to wait for them. */
		async rehearse(
			draw: DrawShip,
			prepare: (shading: string) => Promise<void>,
		) {
			// Without the vision the ship still comes, in the look shown now.
			const next = asked;
			const [made] = await Promise.all(
				[next, shown].map(
					async (vision) =>
						vision !== "none" &&
						prepare(visionShaderId(vision)).then(
							() => true,
							() => false,
						),
				),
			);
			await compileAhead(gl, () => {
				const look = shadingOf(seen);
				// The vision itself may have been made ready before there was a ship to draw in it.
				if (made && next !== "none" && next !== shown)
					draw(gl, light(), visionShaderId(next), bridgeFor(seen));
				draw(gl, light(), look, bridgeFor(seen));
				rehearseFigure(shown === "none" ? "hologram" : look);
			});
		},
		/** Under the sea the figure is a hologram in the craft; the saved shading stays as it is. */
		setHologram(on: boolean, redraw: () => void) {
			if (on === projected) return;
			projected = on;
			if (on && projector === "none") {
				projector = "warming";
				void compileAhead(gl, () => rehearseFigure("hologram")).then(() => {
					projector = "ready";
					if (projected && !signal.aborted) redraw();
				});
			}
		},
		/** Before any shading and before the hologram; both are as they were once it is "none". */
		setVision(vision: AvatarVision, redraw: () => void) {
			// All around it burns; the figure and its ship do not.
			const next = vision === "flame" ? "none" : vision;
			if (next === asked) return;
			asked = next;
			if (next === "none") {
				shown = next;
				return;
			}
			const id = visionShaderId(next);
			void Promise.all([setShading.prepare(id), flight?.prepare(id)])
				.then(async () => {
					if (signal.aborted || asked !== next) return;
					// One after the other: both at once would hold up the page.
					if (flight?.active)
						await compileAhead(gl, () =>
							flight.draw(gl, light(), id, bridgeFor(seen), 0),
						);
					if (signal.aborted || asked !== next) return;
					await compileAhead(gl, () => rehearseFigure(id));
				})
				.then(() => {
					if (signal.aborted || asked !== next) return;
					shown = next;
					redraw();
				})
				// Not to be had now: the look before it stays, and choosing it anew tries again.
				.catch(() => {});
		},
	};
}

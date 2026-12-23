import type { WebGLRenderer } from "three";
import {
	defaultAvatarView,
	type AvatarView,
	type AvatarVision,
} from "../../../domains/avatar";
import type { AvatarShadingController } from "../../../domains/avatar-shader-core";
import {
	visionShaderId,
	type FigureVision,
} from "../../../domains/avatar-shader-vision";

type DrawProps = (shading: string | undefined) => void;

/**
 * Which shading the figure and what it stands on or in are drawn with: the viewer's own choice,
 * unless a vision or the theme behind asks for another. The look before it stays until the next one
 * can be shown at once.
 */
export function createFigureLook({
	gl,
	signal,
	setShading,
	props,
	compileAhead,
	paint,
}: {
	gl: WebGLRenderer;
	signal: AbortSignal;
	setShading: AvatarShadingController;
	/** The ship of the voyage or the projector alone, when there is one. */
	props: {
		readonly active: boolean;
		prepare(shading: string): Promise<unknown>;
		draw: DrawProps;
	};
	compileAhead(renderer: WebGLRenderer, paint: () => void): Promise<unknown>;
	/** Draws the figure once with the shading now set. */
	paint(): void;
}) {
	let seen = defaultAvatarView;
	/** The figure's own vision: asked for, and shown. */
	let asked: FigureVision | "none" = "none";
	let shown: FigureVision | "none" = "none";
	/** The theme's shading in place of the viewer's own; null: it has none. */
	let themed: string | null = null;
	/** The shading last shown without a vision. */
	let held: string | undefined;
	const chosen = () => themed ?? seen.shading;
	const rehearseFigure = (shading: string | undefined) => {
		const current = shown === "none" ? held : visionShaderId(shown);
		setShading(shading);
		paint();
		setShading(current ?? seen.shading);
	};
	/** The shading of the ship: its pilot is no hologram, whatever the figure is. */
	const shadingOfProps = () =>
		shown !== "none"
			? visionShaderId(shown)
			: themed === "hologram"
				? seen.shading
				: chosen();
	return {
		shadingOfProps,
		/** The theme's hologram appears together with its projector: once that is there, or cannot be. */
		figure(view: AvatarView, projectorSettled: boolean) {
			seen = view;
			if (themed !== "hologram" || projectorSettled) held = chosen();
			return setShading.resolve(
				shown === "none" ? (held ?? view.shading) : visionShaderId(shown),
			);
		},
		setThemed(shading: string | null) {
			themed = shading;
		},
		/** The props and the hologram appear together, and only once nothing has to wait for them. */
		async rehearse(
			draw: DrawProps,
			prepare: (shading: string) => Promise<void>,
		) {
			// Without the vision the props still come, in the look shown now.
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
			// The figure may have gone meanwhile; what it drew with is not to be made anew.
			if (signal.aborted) return;
			await compileAhead(gl, () => {
				// The vision itself may have been made ready before there were any props to draw in it.
				if (made && next !== "none" && next !== shown)
					draw(visionShaderId(next));
				draw(shadingOfProps());
				rehearseFigure(shown === "none" ? chosen() : visionShaderId(shown));
			});
		},
		/** Has made what the look asked for now needs of the figure. */
		async rehearseSelf() {
			await compileAhead(gl, () =>
				rehearseFigure(shown === "none" ? chosen() : visionShaderId(shown)),
			);
		},
		/** Before any shading and before the hologram; both are as they were once it is "none". */
		async setVision(vision: AvatarVision, redraw: () => void) {
			// All around it burns; the figure and its ship do not.
			const next = vision === "flame" ? "none" : vision;
			if (next === asked) return;
			asked = next;
			if (next === "none") {
				shown = next;
				return;
			}
			const id = visionShaderId(next);
			await Promise.all([setShading.prepare(id), props.prepare(id)])
				.then(async () => {
					if (signal.aborted || asked !== next) return;
					// One after the other: both at once would hold up the page.
					if (props.active) await compileAhead(gl, () => props.draw(id));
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

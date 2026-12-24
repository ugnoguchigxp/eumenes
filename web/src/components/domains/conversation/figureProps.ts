import {
	defaultAvatarView,
	frameGlbFigure,
	solveBridge,
	type AvatarView,
	type Bridge,
	type FigureView,
	type FlightFrame,
	type GlbFigure,
} from "../../../domains/avatar";
import type { AvatarShadingController } from "../../../domains/avatar-shader-core";
import type { FigureVision } from "../../../domains/avatar-shader-vision";
import { avatarShaders } from "./avatarShaderRegistry";
import { createFigureLook } from "./figureLook";
import type { createGlbStage } from "./glbStage";
import type { Projection } from "./themeShading";

type Stage = Awaited<ReturnType<typeof createGlbStage>>;

/** How the figure was last asked to look. */
export type AskedLook = {
	view: FigureView;
	flight?: FlightFrame;
	projection: Projection;
	vision: FigureVision | "none";
};

/**
 * What the figure stands in or on, and the look that goes with it: the ship of the voyage with its
 * own projector, the projector alone, or nothing.
 */
export function createFigureProps({
	host,
	signal,
	stage,
	asset,
	flies,
	figure,
	setShading,
	paint,
}: {
	host: HTMLElement;
	signal: AbortSignal;
	stage: Stage;
	asset: Awaited<ReturnType<Stage["dressed"]>>;
	/** Whether this figure has a ship. */
	flies: boolean;
	figure: GlbFigure;
	setShading: AvatarShadingController;
	/** Draws the figure once with the shading now set. */
	paint(): void;
}) {
	const { gl, actors } = stage;
	const { compileAhead, projectionFrame } = actors;
	const canvas = gl.domElement;
	const asked: AskedLook = {
		view: defaultAvatarView,
		projection: { shading: null, projector: false },
		vision: "none",
	};
	let clock = 0;
	/** The ship under the figure, for this framing; its projector is there only under a hologram. */
	const bridgeFor = (
		view: AvatarView,
		projector = asked.projection.projector,
	): Bridge => {
		const { clientWidth: width, clientHeight: height } = host;
		const aspect = Math.max(1, width) / Math.max(1, height);
		const frame = projectionFrame(view, aspect, figure);
		const bridge = solveBridge({
			width,
			height,
			horizontal: 0.5 + (figure.centerX - frame.x) / frame.width,
			feet: 0.5 + (frame.y - figure.bottom) / frame.height,
			span: frame.height,
		});
		return projector ? bridge : { ...bridge, pad: null };
	};
	const berth = () => ({
		light: stage.incident ?? [1, 1, 1, 0],
		bridge: bridgeFor(asked.view),
	});
	const footing = () => ({
		figure,
		frame: projectionFrame(
			asked.view,
			canvas.width / canvas.height,
			figure,
			false,
		),
	});
	const flight = flies
		? actors.createFlightStage(asset, avatarShaders, (draw, shade) =>
				look.rehearse((shading) => draw(gl, berth(), shading), shade),
			)
		: undefined;
	const alone = actors.createProjectorStage(avatarShaders, (draw, shade) =>
		look.rehearse((shading) => draw(gl, footing(), shading), shade),
	);
	const draw = (shading: string | undefined, pulse = 0) => {
		if (flight?.active) flight.draw(gl, berth(), shading, pulse);
		else alone.draw(gl, footing(), shading, pulse);
	};
	const look = createFigureLook({
		gl,
		signal,
		setShading,
		props: {
			get active() {
				return !!flight?.active || alone.active;
			},
			prepare: (shading) =>
				Promise.all([flight?.prepare(shading), alone.prepare(shading)]),
			draw,
		},
		compileAhead,
		paint,
	});
	/** The ship is asked for, and has not failed to come. */
	const sailing = () => !!asked.flight && !flight?.missing;
	const setFlight =
		flight &&
		((frame: FlightFrame | undefined, redraw: () => void) => {
			asked.flight = frame;
			return flight.ask(frame, redraw);
		});
	const setProjection = (next: Projection, redraw: () => void) => {
		// What a hologram stands on stays under it until the vision that comes for it is ready.
		const kept = look.waiting && asked.projection.projector;
		const projection = kept ? { ...next, projector: true } : next;
		asked.projection = projection;
		look.setThemed(projection.shading);
		// The ship brings a projector of its own.
		return alone.ask(
			projection.projector && !sailing() ? { clock } : undefined,
			redraw,
		);
	};
	const setVision = (vision: FigureVision | "none", redraw: () => void) => {
		asked.vision = vision;
		return look.setVision(vision, redraw);
	};
	return {
		asked,
		setFlight,
		setProjection,
		setVision,
		bridge:
			flight &&
			((view: AvatarView, projector: boolean) =>
				flight.missing ? null : bridgeFor(view, projector)),
		/** Settles once all is ready to be shown as another figure is asked to look by then. */
		async takeOver(other: AskedLook) {
			const redraw = () => {};
			const now = () => {
				const { view, flight, projection, vision } = other;
				const { shading, projector } = projection;
				return [view.shading, !!flight, shading, projector, vision].join();
			};
			let ready: string;
			do {
				ready = now();
				asked.view = other.view;
				look.figure(other.view, false);
				await Promise.all([
					setFlight?.(other.flight, redraw),
					setProjection(other.projection, redraw),
					setVision(other.vision, redraw),
				]);
				signal.throwIfAborted();
				await look.rehearseSelf();
				signal.throwIfAborted();
				// It may have been asked for another look meanwhile.
			} while (ready !== now());
		},
		/** The look and the framing of this moment. */
		show(view: FigureView, time: number) {
			asked.view = view;
			clock = time;
			const aboard = !!flight?.active && !!stage.incident;
			const own = sailing() ? flight! : alone;
			const { id } = look.figure(view, own.active || own.missing);
			const pedestal = !aboard && alone.active;
			return {
				shading: id,
				aboard,
				/** Whether the projector is under the figure. */
				projected: pedestal || (aboard && asked.projection.projector),
				frame: (aspect: number) =>
					aboard || pedestal
						? projectionFrame(view, aspect, figure, aboard)
						: frameGlbFigure(view, aspect, figure),
				/** Draws the figure before what it stands in or on. */
				draw(pulse: number, drawFigure: () => void) {
					if (!aboard && !pedestal) return drawFigure();
					draw(look.shadingOfProps(), pulse);
					const clear = gl.autoClear;
					gl.autoClear = false;
					try {
						drawFigure();
					} finally {
						gl.autoClear = clear;
					}
				},
			};
		},
		dispose() {
			flight?.dispose();
			alone.dispose();
		},
	};
}

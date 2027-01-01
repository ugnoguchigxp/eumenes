import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	readAssistantMouth,
	type MouthArticulation,
	type VowelMix,
} from "../../../domains/audio";
import {
	type AvatarView,
	createAerial,
	createRibbons,
	createSpace,
	createSubmarine,
	createTrain,
	createWalk,
	defaultFlightChoice,
	defaultSubmarineChoice,
	defaultTrainChoice,
	defaultWalkChoice,
	saveAvatarView,
	type Aerial,
	type FlightChoice,
	type AvatarBackground,
	type AvatarCue,
	type AvatarGait,
	type AvatarThemeKind,
	type AvatarVision,
	type Bridge,
	type FigureView,
	type RibbonStrength,
	type Ribbons,
	type Space,
	type Submarine,
	type Train,
	type SubmarineChoice,
	type TrainChoice,
	type Walk,
	type WalkChoice,
} from "../../../domains/avatar";
import type { FigureVision } from "../../../domains/avatar-shader-vision";
import { AvatarThemeControls } from "./AvatarThemeControls";
import { AvatarViewControls, type AvatarWardrobe } from "./AvatarViewControls";
import { keepLayer } from "./keepLayer";
import { keepModel, useMaker } from "./keepModel";
import { sceneryOf } from "./SceneryChoice";
import {
	keepLook,
	useFigureView,
	type AskedFigure,
	type FigureShader,
	type FigureShaderOption,
} from "./themeShading";
import "./avatar-stage.css";

/** The saved image and colour behind the model, with the operations that change them. */
export type AvatarBackdrop = {
	/** null: no image; the colour or the built-in gradient shows. */
	url: string | null;
	/** The saved `#rrggbb` colour; null keeps the built-in gradient. */
	color: AvatarBackground;
	/** A settings save is in flight. */
	busy: boolean;
	onPick(): void;
	onClear(): void;
	/** Resolves false when the colour was not saved. */
	onColor(color: AvatarBackground): Promise<boolean>;
	/** Removes the image and the colour together. */
	onReset(): void;
};

/**
 * What moves behind the model, chosen apart from the colour and the image: nothing, the ribbons
 * of light (drawn over the colour and the image), or a scene covering them. One at a time.
 */
export type AvatarTheme = {
	kind: AvatarThemeKind;
	/** How strongly the ribbons follow the agent; kept while another theme is chosen. */
	ribbons: RibbonStrength;
	onKind(kind: AvatarThemeKind): void;
	onRibbons(strength: RibbonStrength): void;
	/** How the theme is drawn, whichever is chosen; the figure has a look of its own. Absent: as it is. */
	vision?: AvatarVision;
	/** Without it there is no control for it. */
	onVision?(vision: AvatarVision): void;
	/** The train window's time, season and weather; kept while another theme is chosen. */
	train?: TrainChoice;
	/** Saves the parts given. Without it and `train` the window has no control. */
	onTrain?(next: Partial<TrainChoice>): void;
	/** Time and season back to automatic, the weather to fine. */
	onTrainReset?(): void;
	/** Why the last save of the choice failed; absent or null: none. */
	trainError?: string | null;
	/** The submarine window's time, sight and water; kept while another theme is chosen. */
	submarine?: SubmarineChoice;
	/** Saves the parts given. Without it and `submarine` the window has no control. */
	onSubmarine?(next: Partial<SubmarineChoice>): void;
	/** The clock's time, each sight in turn, the water as it is. */
	onSubmarineReset?(): void;
	submarineError?: string | null;
	/** The walk's time, season and weather; kept while another theme is chosen. */
	walk?: WalkChoice;
	/** Saves the parts given. Without it and `walk` the walk has no control. */
	onWalk?(next: Partial<WalkChoice>): void;
	/** Time and season back to automatic, the weather to fine. */
	onWalkReset?(): void;
	/** The same area once more, on a new road. The stage sees to it itself: nothing is saved. */
	onWalkAgain?(): void;
	walkError?: string | null;
	/** The flight's time and country; kept while another theme is chosen. */
	flight?: FlightChoice;
	/** Saves the parts given. Without it and `flight` the flight has no control. */
	onFlight?(next: Partial<FlightChoice>): void;
	/** The clock's time again, any country in turn. */
	onFlightReset?(): void;
	flightError?: string | null;
};

/** The picker reports every step of a drag; only the colour it rests on is saved. */
const colorSaveDelayMs = 300;
/** The model and every layer behind it are drawn 24 times a second. */
const frameMs = 1000 / 24;

type AvatarModel = AskedFigure & {
	canvas: HTMLCanvasElement;
	resize(): void;
	dispose(): void;
	render(
		time: number,
		motion: AvatarCue["motion"],
		mouth: number,
		intensity: number | undefined,
		view: FigureView,
		cue: AvatarCue | null | undefined,
		vowels?: VowelMix,
	): void;
	/** How the voyage's own ship lies under the figure; null for a figure without a cockpit. */
	bridge?(view: AvatarView, projector: boolean): Bridge | null;
	setBackgroundColor?(color: AvatarBackground): void;
	/** The light of the theme behind (r, g, b, amount) on the figure: the ribbons', the star's on the voyage, or the window's; true when its lights changed. */
	setRibbonLight?(light: ArrayLike<number> | null): boolean;
	/** Pavement heading and camera sway, cleared when the walk ends. */
	setGait?(gait: AvatarGait | null): void;
};

/** Makes a theme's layer in the host, or null where it cannot be drawn. */
type MakeLayer<Layer> = (
	host: HTMLElement,
	onLost?: () => void,
) => Layer | null;

/**
 * Only the chosen scenery is kept. It can light the figure and the walk shares its heading and sway.
 */
function keepScenery(
	host: HTMLElement,
	onLost: () => void,
	lend: (light: ArrayLike<number> | null) => void,
	walkAlong: (gait: AvatarGait | null) => void,
	bridge: () => Bridge | null,
	make: {
		space: MakeLayer<Space>;
		train: MakeLayer<Train>;
		submarine: MakeLayer<Submarine>;
		walk: MakeLayer<Walk>;
		flight: MakeLayer<Aerial>;
	},
) {
	const space = keepLayer(
		() => make.space(host, onLost),
		() => lend(null),
	);
	const train = keepLayer(
		() => make.train(host, onLost),
		() => lend(null),
	);
	const submarine = keepLayer(
		() => make.submarine(host, onLost),
		() => lend(null),
	);
	const walk = keepLayer(
		() => make.walk(host, onLost),
		() => {
			lend(null);
			walkAlong(null);
		},
	);
	const flight = keepLayer(
		() => make.flight(host, onLost),
		() => lend(null),
	);
	const layers = [space, train, submarine, walk, flight];
	const paint =
		(seconds: number, still: boolean) =>
		(layer: Train | Submarine | Walk | Aerial, vision: AvatarVision) => {
			layer.vision(vision);
			const moving = layer.render(seconds, still);
			lend(layer.light);
			return moving;
		};
	return {
		flight: () => space.made?.flight,
		get made() {
			return layers.find((layer) => layer.made)?.made;
		},
		drop() {
			for (const layer of layers) layer.drop();
		},
		/** Draws the chosen one and lets the other go; says whether it is still moving. */
		draw(inputs: StageInputs, seconds: number, still: boolean) {
			const chosen = inputs.scenery;
			const { vision } = inputs;
			if (chosen !== "space") space.drop();
			if (chosen !== "train") train.drop();
			if (chosen !== "submarine") submarine.drop();
			if (chosen !== "walk") walk.drop();
			if (chosen !== "flight") flight.drop();
			if (chosen === "space")
				return space.draw((layer) => {
					layer.vision(vision);
					const moving = layer.render(seconds, still, bridge());
					lend(layer.light);
					return moving;
				});
			if (chosen === "flight")
				return flight.draw((layer) => {
					layer.environment(inputs.flight);
					return paint(seconds, still)(layer, vision);
				});
			if (chosen === "walk")
				return walk.draw((layer) => {
					layer.environment(inputs.walk, inputs.walks);
					const moving = paint(seconds, still)(layer, vision);
					walkAlong(layer.gait);
					return moving;
				});
			if (chosen === "submarine")
				return submarine.draw((layer) => {
					layer.environment(inputs.submarine);
					return paint(seconds, still)(layer, vision);
				});
			return (
				chosen === "train" &&
				train.draw((layer) => {
					// Cheap and idempotent: only a changed choice starts the window's slow turn.
					layer.environment(inputs.train);
					return paint(seconds, still)(layer, vision);
				})
			);
		},
	};
}

/** What the ribbons are told about one frame: every value was judged elsewhere. */
function ribbonInput(
	cue: AvatarCue | null | undefined,
	phase: "neutral" | "listening" | "thinking",
	mouth: number,
	offset: number,
	still: boolean,
): Parameters<Ribbons["render"]>[1] {
	const voiced = mouth > 0.02;
	return {
		emotion: cue?.emotion,
		tone: cue?.tone,
		expressing: !!cue || voiced,
		// Speech cues always say whether they sound; a shown feeling alone is silent.
		speaking: cue ? cue.speaking === true : voiced,
		utterance: cue?.gestureKey ?? cue?.key,
		phase,
		level: mouth / 0.7,
		anchor: Math.min(0.85, Math.max(0.15, 0.5 + offset)),
		still,
	};
}

/**
 * The colour being picked shows at once; it is saved once the picker rests and nothing else is
 * saving. Switching the background away before that still saves it.
 */
function usePickedColor(backdrop?: AvatarBackdrop) {
	const saved = backdrop?.color ?? null;
	const [picking, setPicking] = useState<{ color: AvatarBackground } | null>(
		null,
	);
	const background = picking ? picking.color : saved;
	const saveColor = useRef(backdrop?.onColor);
	useEffect(() => {
		saveColor.current = backdrop?.onColor;
	});
	const busy = backdrop?.busy ?? false;
	useEffect(() => {
		if (!picking || busy) return;
		const settle = () => setPicking((now) => (now === picking ? null : now));
		const timer = setTimeout(() => {
			const save = saveColor.current;
			if (!save || picking.color === saved) return settle();
			// Saved: the settings now hold it. Refused or failed: the saved colour shows again.
			void save(picking.color).then(settle);
		}, colorSaveDelayMs);
		return () => clearTimeout(timer);
	}, [picking, saved, busy]);
	const unsaved = useRef<AvatarBackground | undefined>(undefined);
	useEffect(() => {
		unsaved.current =
			picking && picking.color !== saved ? picking.color : undefined;
	}, [picking, saved]);
	useEffect(
		() => () => {
			if (unsaved.current !== undefined)
				void saveColor.current?.(unsaved.current);
		},
		[],
	);
	return {
		background,
		pickColor: (color: AvatarBackground) => setPicking({ color }),
		/** The image goes with the colour. */
		resetBackground: () => {
			setPicking(null);
			backdrop?.onReset();
		},
	};
}

/** The model's view or what is behind it: one menu is open at a time, and none without controls. */
function useStageMenu(available: boolean) {
	const [menu, setMenu] = useState<"view" | "theme" | null>(null);
	if (menu && !available) setMenu(null);
	const openView = useCallback(
		(open: boolean) => setMenu(open ? "view" : null),
		[],
	);
	const openTheme = useCallback(
		(open: boolean) => setMenu(open ? "theme" : null),
		[],
	);
	return { menu, openView, openTheme };
}

/** Publish the latest theme inputs to the drawing loop without replacing the model. */
function useStageInputs(
	theme: AvatarTheme | undefined,
	cue: AvatarCue | null,
	phase: "neutral" | "listening" | "thinking",
	themed: string | null,
	figureVision: FigureVision | "none",
	walks: number,
) {
	// null: the ribbons are not the chosen theme.
	const strength = theme?.kind === "ribbons" ? theme.ribbons : null;
	const scenery = sceneryOf(theme?.kind);
	const vision = theme?.vision ?? "none";
	const { time, season, weather, landscape } =
		theme?.train ?? defaultTrainChoice;
	const sea = theme?.submarine ?? defaultSubmarineChoice;
	const walk = theme?.walk ?? defaultWalkChoice;
	const air = theme?.flight ?? defaultFlightChoice;
	return useMemo(
		() => ({
			cue,
			phase,
			strength,
			scenery,
			themed,
			figureVision,
			vision,
			train: { time, season, weather, landscape },
			flight: { time: air.time, land: air.land },
			submarine: { time: sea.time, sight: sea.sight, water: sea.water },
			walk: {
				time: walk.time,
				season: walk.season,
				weather: walk.weather,
				pace: walk.pace,
				land: walk.land,
				nature: walk.nature,
				cyberpunk: walk.cyberpunk,
				steampunk: walk.steampunk,
				edo: walk.edo,
				spacestation: walk.spacestation,
				hangar: walk.hangar,
				garden: walk.garden,
				tiny: walk.tiny,
			},
			walks,
		}),
		[
			cue,
			phase,
			strength,
			scenery,
			themed,
			figureVision,
			vision,
			time,
			season,
			weather,
			landscape,
			sea.time,
			sea.sight,
			sea.water,
			walk.time,
			walk.season,
			walk.weather,
			walk.pace,
			walk.land,
			walk.nature,
			walk.cyberpunk,
			walk.steampunk,
			walk.edo,
			walk.spacestation,
			walk.hangar,
			walk.garden,
			walk.tiny,
			walks,
			air.time,
			air.land,
		],
	);
}

type StageInputs = ReturnType<typeof useStageInputs>;

type AvatarStageProps = {
	active: boolean;
	cue?: AvatarCue | null;
	phase?: "neutral" | "listening" | "thinking";
	interactive?: boolean;
	backdrop?: AvatarBackdrop;
	/** Absent: nothing moves behind the model and there is no control for it. */
	theme?: AvatarTheme;
	/** Absent: the figure has nothing else to wear. */
	wardrobe?: AvatarWardrobe;
	kind: "glb-batler" | "glb-maid";
	/** What the figure can be drawn in, and what is chosen of it. Either absent: as it is, with no control. */
	shaders?: readonly FigureShaderOption[];
	shader?: FigureShader;
	createModel: Parameters<typeof useMaker<AvatarModel>>[0];
	createRibbonLayer?: MakeLayer<Ribbons>;
	createSpaceLayer?: MakeLayer<Space>;
	createTrainLayer?: MakeLayer<Train>;
	createSubmarineLayer?: MakeLayer<Submarine>;
	createWalkLayer?: MakeLayer<Walk>;
	createFlightLayer?: MakeLayer<Aerial>;
};

/** Animation stays outside React; unmount, tab hiding and context loss cancel its single loop. */
export function AvatarStage({
	active,
	cue = null,
	phase = "neutral",
	interactive = false,
	backdrop,
	theme,
	wardrobe,
	kind,
	shaders,
	shader,
	createModel,
	createRibbonLayer = createRibbons,
	createSpaceLayer = createSpace,
	createTrainLayer = createTrain,
	createSubmarineLayer = createSubmarine,
	createWalkLayer = createWalk,
	createFlightLayer = createAerial,
}: AvatarStageProps) {
	const host = useRef<HTMLDivElement>(null);
	const { menu, openView, openTheme } = useStageMenu(interactive && active);
	const drawn = useFigureView(kind, shaders, shader, theme);
	const { framing, view } = drawn;
	const viewRef = useRef(view);
	const { background, pickColor, resetBackground } = usePickedColor(backdrop);
	const redraw = useRef<(() => void) | undefined>(undefined);
	const lightColor = useRef(background);
	useEffect(() => {
		lightColor.current = background;
		redraw.current?.();
	}, [background]);
	/** How often another walk through the same area was asked for. */
	const [walks, setWalks] = useState(0);
	const inputs = useStageInputs(
		theme,
		cue,
		phase,
		drawn.themed,
		drawn.vision,
		walks,
	);
	const latest = useRef(inputs);
	// With reduced motion the loop rests between changes. Wake it for new controls or a cue.
	const wake = useRef<(() => void) | undefined>(undefined);
	useEffect(() => {
		latest.current = inputs;
		wake.current?.();
	}, [inputs]);
	useEffect(() => saveAvatarView(framing, kind), [framing, kind]);
	useEffect(() => {
		viewRef.current = view;
		redraw.current?.();
	}, [view]);
	const followMaker = useMaker(createModel);
	useEffect(() => {
		const element = host.current;
		if (!element || !active) return;
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
		let observer: ResizeObserver | undefined;
		let frame = 0;
		let previous = -Infinity;
		let mouth = 0;
		const articulation: MouthArticulation = {};
		let glowing = false;
		const look = keepLook(() => ({
			...latest.current,
			view: viewRef.current,
		}));
		let stale = true;
		const origin = performance.now();
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		// With reduced motion the loop may be resting when a context goes: start it again.
		const woken = () => wake.current?.();
		/** The theme behind lends the figure its light; a still figure is then drawn once more. */
		const lend = (light: ArrayLike<number> | null) => {
			if (figure.made?.setRibbonLight?.(light)) stale = true;
		};
		const unlit = () => lend(null);
		const ribbonLayer = keepLayer(
			() => createRibbonLayer(element, woken),
			unlit,
		);
		const walkAlong = (gait: AvatarGait | null) => figure.made?.setGait?.(gait);
		/** Without the figure its ship goes too: only space itself is left. */
		const bridge = () => {
			const view = viewRef.current;
			if (view.hidden) return null;
			return figure.made?.bridge?.(view, look.projection().projector) ?? null;
		};
		const scenes = keepScenery(element, woken, lend, walkAlong, bridge, {
			space: createSpaceLayer,
			train: createTrainLayer,
			submarine: createSubmarineLayer,
			walk: createWalkLayer,
			flight: createFlightLayer,
		});
		/** The ribbons share the model's loop and never take it down with them. */
		const drawRibbons = (timestamp: number, mouth: number) => {
			const { cue, phase, strength, vision } = latest.current;
			if (!strength) {
				ribbonLayer.drop();
				return false;
			}
			return ribbonLayer.draw((layer) => {
				layer.vision(vision);
				const moving = layer.render(
					timestamp / 1000,
					ribbonInput(cue, phase, mouth, viewRef.current.x, reduced.matches),
					strength,
				);
				lend(layer.light);
				return moving;
			});
		};
		const release = () => {
			stop();
			ribbonLayer.drop();
			scenes.drop();
			observer?.disconnect();
			figure.drop();
		};
		const figure = keepModel<AvatarModel>(element, (event) => {
			event.preventDefault();
			element.dataset.avatarState = "context-lost";
			release();
		});
		const drawScenery = (timestamp: number) => {
			scenes.draw(latest.current, timestamp / 1000, reduced.matches);
		};
		const draw = (timestamp: number) => {
			frame = 0;
			const model = figure.made;
			if (!model || document.visibilityState === "hidden") return;
			const elapsed = timestamp - previous;
			// A frame up to 2 ms early still counts, and the next one is due a 24th of a second after
			// this one was: a 60 Hz display then takes turns of two and three frames, not always three.
			const due = elapsed >= frameMs - 2;
			const inSpace = latest.current.scenery === "space" && kind === "glb-maid";
			const backdropFirst = latest.current.scenery === "walk" || inSpace;
			// Share the current step or jump with the figure in this frame.
			if (due && backdropFirst) drawScenery(timestamp);
			if (due) {
				previous = elapsed < 2 * frameMs ? previous + frameMs : timestamp;
				mouth = reduced.matches ? 0 : readAssistantMouth(articulation);
				const { hidden } = viewRef.current;
				// With reduced motion the still model is drawn once; only the ribbons' colour goes on.
				// A hidden one is not drawn at all, while what is behind it goes on.
				if (hidden) stale = false;
				else if (!reduced.matches || stale) {
					stale = false;
					try {
						const time = reduced.matches ? 0 : (timestamp - origin) / 1000;
						const { phase, cue } = latest.current;
						const flight = inSpace ? scenes.flight() : undefined;
						look.ask(model, flight, sync);
						model.render(
							time,
							reduced.matches ? "neutral" : (cue?.motion ?? phase),
							mouth,
							cue?.intensity,
							viewRef.current,
							reduced.matches ? null : cue,
							reduced.matches ? undefined : articulation.vowels,
						);
					} catch {
						element.dataset.avatarState = "render-failed";
						release();
						return;
					}
				}
				// Shown again only once it has been drawn anew.
				model.canvas.style.visibility = hidden ? "hidden" : "";
			}
			// Every layer behind is drawn with the model, 24 times a second.
			if (due && !backdropFirst) drawScenery(timestamp);
			if (due) glowing = drawRibbons(timestamp, mouth);
			// A still model whose light the ribbons changed is drawn once more.
			if (!reduced.matches || glowing || stale)
				frame = requestAnimationFrame(draw);
		};
		const sync = () => {
			stop();
			previous = -Infinity;
			stale = true;
			const model = figure.made;
			if (!model) return;
			model.setBackgroundColor?.(lightColor.current);
			element.dataset.avatarState =
				document.visibilityState === "hidden" ? "paused" : "ready";
			draw(performance.now());
		};
		redraw.current = sync;
		wake.current = () => {
			const { strength, scenery } = latest.current;
			const made = ribbonLayer.made || scenes.made;
			const model = figure.made;
			if (!model) return;
			const anew = look.changed(model, !!scenes.flight());
			// Turning a layer off also needs one frame, to take it away.
			if (!(made || strength || scenery || anew)) return;
			// Kept until a frame has shown the change: one inside the frame-rate limit must not end the loop.
			glowing = true;
			if (reduced.matches && anew) stale = true;
			if (!frame) frame = requestAnimationFrame(draw);
		};
		const bring = async (make: typeof createModel) => {
			if (!figure.made) element.dataset.avatarState = "loading";
			try {
				if (!(await figure.bring(make))) return;
				observer?.disconnect();
				observer = new ResizeObserver(() => {
					figure.made?.resize();
					scenes.made?.resize();
					ribbonLayer.made?.resize();
					sync();
				});
				observer.observe(element);
				sync();
			} catch {
				element.dataset.avatarState = "load-failed";
				release();
			}
		};
		const unfollow = followMaker((make) => void bring(make));
		document.addEventListener("visibilitychange", sync);
		reduced.addEventListener("change", sync);
		return () => {
			redraw.current = undefined;
			wake.current = undefined;
			unfollow();
			release();
			document.removeEventListener("visibilitychange", sync);
			reduced.removeEventListener("change", sync);
		};
	}, [
		active,
		kind,
		followMaker,
		createRibbonLayer,
		createSpaceLayer,
		createTrainLayer,
		createSubmarineLayer,
		createWalkLayer,
		createFlightLayer,
	]);
	return (
		<div
			className="avatar-background"
			ref={host}
			data-avatar-kind={kind}
			data-avatar-state={active ? "loading" : "inactive"}
			style={background ? { background } : undefined}
		>
			{backdrop?.url && (
				<div
					className="avatar-backdrop"
					style={{ backgroundImage: `url("${backdrop.url}")` }}
				/>
			)}
			<output className="avatar-unavailable">
				3Dモデルを読み込めませんでした。他の背景に切り替えて引き続き利用できます。
			</output>
			<output className="avatar-loading">3Dモデルを読み込み中…</output>
			{interactive && active && (
				<div className="avatar-menus">
					<AvatarViewControls
						open={menu === "view"}
						onOpenChange={openView}
						shader={drawn.choice}
						view={framing}
						onChange={drawn.change}
						theme={theme}
						wardrobe={wardrobe}
					/>
					<AvatarThemeControls
						open={menu === "theme"}
						onOpenChange={openTheme}
						theme={
							theme && {
								...theme,
								onWalkAgain: () => setWalks((times) => times + 1),
							}
						}
						background={background}
						onBackgroundChange={pickColor}
						onBackgroundReset={resetBackground}
						backdrop={backdrop}
					/>
				</div>
			)}
		</div>
	);
}

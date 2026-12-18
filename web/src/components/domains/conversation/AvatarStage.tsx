import { useEffect, useRef, useState } from "react";
import { readAssistantMouth } from "../../../domains/audio";
import {
	type AvatarView,
	createRibbons,
	createSpace,
	readAvatarView,
	saveAvatarView,
	type AvatarBackground,
	type AvatarCue,
	type AvatarThemeKind,
	type RibbonStrength,
	type Ribbons,
	type Space,
} from "../../../domains/avatar";
import type { AvatarShaderOption } from "../../../domains/avatar-shader-core/contracts";
import { AvatarViewControls } from "./AvatarViewControls";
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
 * of light (drawn over the colour and the image) or the voyage through space (which covers
 * them). One at a time; returning to the built-in background leaves the choice as it is.
 */
export type AvatarTheme = {
	kind: AvatarThemeKind;
	/** How strongly the ribbons follow the agent; kept while another theme is chosen. */
	ribbons: RibbonStrength;
	onKind(kind: AvatarThemeKind): void;
	onRibbons(strength: RibbonStrength): void;
};

/** The picker reports every step of a drag; only the colour it rests on is saved. */
const colorSaveDelayMs = 300;

type AvatarModel = {
	canvas: HTMLCanvasElement;
	resize(): void;
	dispose(): void;
	render(
		time: number,
		motion: AvatarCue["motion"],
		mouth: number,
		intensity: number | undefined,
		view: AvatarView,
		cue: AvatarCue | null | undefined,
	): void;
	setBackgroundColor?(color: AvatarBackground): void;
	/** The light of the theme behind (r, g, b, amount) on the figure: the ribbons', or the star's on the voyage; true when its lights changed. */
	setRibbonLight?(light: ArrayLike<number> | null): boolean;
};

/**
 * One layer drawn behind the model in a WebGL context of its own. It is made when first drawn,
 * made again a few times after its context was lost, and never takes the model's loop down.
 */
function keepLayer<Layer extends { readonly lost: boolean; dispose(): void }>(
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

/** Animation stays outside React; unmount, tab hiding and context loss cancel its single loop. */
export function AvatarStage({
	active,
	cue = null,
	phase = "neutral",
	interactive = false,
	backdrop,
	theme,
	kind,
	shaders,
	createModel,
	createRibbonLayer = createRibbons,
	createSpaceLayer = createSpace,
}: {
	active: boolean;
	cue?: AvatarCue | null;
	phase?: "neutral" | "listening" | "thinking";
	interactive?: boolean;
	backdrop?: AvatarBackdrop;
	/** Absent: nothing moves behind the model and there is no control for it. */
	theme?: AvatarTheme;
	kind: "glb-midnight" | "glb-maid";
	shaders?: readonly AvatarShaderOption[];
	createModel: (host: HTMLElement, signal: AbortSignal) => Promise<AvatarModel>;
	createRibbonLayer?: (
		host: HTMLElement,
		onLost?: () => void,
	) => Ribbons | null;
	createSpaceLayer?: (host: HTMLElement, onLost?: () => void) => Space | null;
}) {
	const host = useRef<HTMLDivElement>(null);
	const [view, setView] = useState(() =>
		readAvatarView(
			kind,
			shaders?.map((shader) => shader.id),
		),
	);
	const viewRef = useRef(view);
	const saved = backdrop?.color ?? null;
	// The colour being picked shows at once; it is saved once the picker rests and nothing else is saving.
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
	// Switching the background away before the picker rests still saves the picked colour.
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
	const redraw = useRef<(() => void) | undefined>(undefined);
	const lightColor = useRef(background);
	useEffect(() => {
		lightColor.current = background;
		redraw.current?.();
	}, [background]);
	// null: the ribbons are not the chosen theme.
	const strength = theme?.kind === "ribbons" ? theme.ribbons : null;
	const voyaging = theme?.kind === "space";
	const latest = useRef({ cue, phase, strength, voyaging });
	// With reduced motion the loop rests between changes; a change the layers show starts it again.
	const wake = useRef<(() => void) | undefined>(undefined);
	useEffect(() => {
		latest.current = { cue, phase, strength, voyaging };
		wake.current?.();
	}, [cue, phase, strength, voyaging]);
	useEffect(() => {
		saveAvatarView(view, kind);
		viewRef.current = view;
		redraw.current?.();
	}, [view, kind]);
	useEffect(() => {
		const element = host.current;
		if (!element || !active) return;
		const abort = new AbortController();
		const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
		let model: AvatarModel | undefined;
		let observer: ResizeObserver | undefined;
		let frame = 0;
		let previous = -Infinity;
		let mouth = 0;
		let glowing = false;
		let travelling = false;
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
			if (model?.setRibbonLight?.(light)) stale = true;
		};
		const unlit = () => lend(null);
		const ribbonLayer = keepLayer(
			() => createRibbonLayer(element, woken),
			unlit,
		);
		const spaceLayer = keepLayer(() => createSpaceLayer(element, woken), unlit);
		/** The ribbons share the model's loop and never take it down with them. */
		const drawRibbons = (timestamp: number, mouth: number) => {
			const { cue, phase, strength } = latest.current;
			if (!strength) {
				ribbonLayer.drop();
				return false;
			}
			return ribbonLayer.draw((layer) => {
				const moving = layer.render(
					timestamp / 1000,
					ribbonInput(cue, phase, mouth, viewRef.current.x, reduced.matches),
					strength,
				);
				lend(layer.light);
				return moving;
			});
		};
		const drawSpace = (timestamp: number) => {
			if (!latest.current.voyaging) {
				spaceLayer.drop();
				return false;
			}
			return spaceLayer.draw((layer) => {
				const moving = layer.render(timestamp / 1000, reduced.matches);
				lend(layer.light);
				return moving;
			});
		};
		const release = () => {
			stop();
			ribbonLayer.drop();
			spaceLayer.drop();
			observer?.disconnect();
			model?.canvas.removeEventListener("webglcontextlost", lost);
			model?.dispose();
			model = undefined;
		};
		const lost = (event: Event) => {
			event.preventDefault();
			element.dataset.avatarState = "context-lost";
			release();
		};
		const draw = (timestamp: number) => {
			frame = 0;
			if (
				!model ||
				abort.signal.aborted ||
				document.visibilityState === "hidden"
			)
				return;
			const due = timestamp - previous >= 1000 / 24;
			if (due) {
				previous = timestamp;
				mouth = reduced.matches ? 0 : readAssistantMouth();
				// With reduced motion the still model is drawn once; only the ribbons' colour goes on.
				if (!reduced.matches || stale) {
					stale = false;
					try {
						model.render(
							reduced.matches ? 0 : (timestamp - origin) / 1000,
							reduced.matches
								? "neutral"
								: (latest.current.cue?.motion ?? latest.current.phase),
							mouth,
							latest.current.cue?.intensity,
							viewRef.current,
							reduced.matches ? null : latest.current.cue,
						);
					} catch {
						element.dataset.avatarState = "render-failed";
						release();
						return;
					}
				}
			}
			// The layers behind move on every frame the display gives; the model keeps its own pace.
			if (due || (travelling && !reduced.matches))
				travelling = drawSpace(timestamp);
			if (due || (glowing && !reduced.matches))
				glowing = drawRibbons(timestamp, mouth);
			// A still model whose light the ribbons changed is drawn once more.
			if (!reduced.matches || glowing || stale)
				frame = requestAnimationFrame(draw);
		};
		const sync = () => {
			stop();
			previous = -Infinity;
			stale = true;
			if (!model) return;
			model.setBackgroundColor?.(lightColor.current);
			element.dataset.avatarState =
				document.visibilityState === "hidden" ? "paused" : "ready";
			draw(performance.now());
		};
		redraw.current = sync;
		wake.current = () => {
			const { strength, voyaging } = latest.current;
			// Turning a layer off also needs one frame, to take it away.
			if (
				!model ||
				!(ribbonLayer.made || strength || spaceLayer.made || voyaging)
			)
				return;
			// Kept until a frame has shown the change: one inside the frame-rate limit must not end the loop.
			glowing = true;
			if (!frame) frame = requestAnimationFrame(draw);
		};
		element.dataset.avatarState = "loading";
		void createModel(element, abort.signal)
			.then((loaded) => {
				if (abort.signal.aborted) {
					loaded.dispose();
					return;
				}
				model = loaded;
				model.canvas.addEventListener("webglcontextlost", lost);
				observer = new ResizeObserver(() => {
					model?.resize();
					spaceLayer.made?.resize();
					ribbonLayer.made?.resize();
					sync();
				});
				observer.observe(element);
				sync();
			})
			.catch(() => {
				if (!abort.signal.aborted) element.dataset.avatarState = "load-failed";
				release();
			});
		document.addEventListener("visibilitychange", sync);
		reduced.addEventListener("change", sync);
		return () => {
			redraw.current = undefined;
			wake.current = undefined;
			abort.abort();
			release();
			document.removeEventListener("visibilitychange", sync);
			reduced.removeEventListener("change", sync);
		};
	}, [active, createModel, createRibbonLayer, createSpaceLayer]);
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
				<AvatarViewControls
					shaders={shaders}
					view={view}
					onChange={setView}
					background={background}
					onBackgroundChange={(color) => setPicking({ color })}
					onBackgroundReset={() => {
						setPicking(null);
						backdrop?.onReset();
					}}
					backdrop={backdrop}
					theme={theme}
				/>
			)}
		</div>
	);
}

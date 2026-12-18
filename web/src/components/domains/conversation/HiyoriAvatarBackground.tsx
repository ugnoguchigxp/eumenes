import { useEffect, useRef, useState } from "react";
import { readAssistantMouth } from "../../../domains/audio";
import {
	createHiyori,
	createRibbons,
	readAvatarView,
	saveAvatarView,
	type AvatarBackground,
	type AvatarCue,
	type RibbonStrength,
	type Ribbons,
} from "../../../domains/avatar";
import type { AvatarShaderOption } from "../../../domains/avatar-shader-core/contracts";
import { HiyoriViewControls } from "./HiyoriViewControls";
import "./hiyori-avatar.css";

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
 * The ribbons of light behind the model, chosen apart from the colour and the image: they are
 * drawn over either, and returning to the built-in background leaves them as they are.
 */
export type AvatarRibbons = {
	strength: RibbonStrength;
	onChange(strength: RibbonStrength): void;
};

/** The picker reports every step of a drag; only the colour it rests on is saved. */
const colorSaveDelayMs = 300;

type AvatarModel = Pick<
	Awaited<ReturnType<typeof createHiyori>>,
	"canvas" | "resize" | "render" | "dispose"
> & {
	setBackgroundColor?(color: AvatarBackground): void;
	/** 3D only: the ribbons' light (r, g, b, amount) on the figure; true when its lights changed. */
	setRibbonLight?(light: ArrayLike<number> | null): boolean;
};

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
export function HiyoriAvatarBackground({
	active,
	cue = null,
	phase = "neutral",
	interactive = false,
	backdrop,
	ribbons,
	kind = "live2d-hiyori",
	shaders,
	createModel = createHiyori,
	createRibbonLayer = createRibbons,
}: {
	active: boolean;
	cue?: AvatarCue | null;
	phase?: "neutral" | "listening" | "thinking";
	interactive?: boolean;
	backdrop?: AvatarBackdrop;
	/** Absent: no ribbons and no control for them. */
	ribbons?: AvatarRibbons;
	kind?: "live2d-hiyori" | "glb-midnight" | "glb-maid";
	shaders?: readonly AvatarShaderOption[];
	createModel?: (
		host: HTMLElement,
		signal: AbortSignal,
	) => Promise<AvatarModel>;
	createRibbonLayer?: (
		host: HTMLElement,
		onLost?: () => void,
	) => Ribbons | null;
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
		if (kind !== "live2d-hiyori") redraw.current?.();
	}, [background, kind]);
	const strength = ribbons?.strength ?? "off";
	const latest = useRef({ cue, phase, strength });
	// With reduced motion the loop rests between changes; a change the ribbons show starts it again.
	const wake = useRef<(() => void) | undefined>(undefined);
	useEffect(() => {
		latest.current = { cue, phase, strength };
		wake.current?.();
	}, [cue, phase, strength]);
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
		// undefined: not made (the choice is "off"); null: this browser cannot draw them.
		let layer: Ribbons | null | undefined;
		let glowing = false;
		let stale = true;
		let remade = 0;
		let drawnSince = 0;
		const origin = performance.now();
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const dropRibbons = () => {
			if (layer && model?.setRibbonLight?.(null)) stale = true;
			layer?.dispose();
			layer = undefined;
		};
		/** The ribbons share the model's loop and never take it down with them. */
		const drawRibbons = (timestamp: number, mouth: number) => {
			const { cue, phase, strength } = latest.current;
			if (strength === "off") {
				dropRibbons();
				return false;
			}
			try {
				// A lost context does not come back to its canvas: make the ribbons again, a few times at most.
				if (layer?.lost) {
					dropRibbons();
					if (++remade > 3) layer = null;
				}
				if (layer === undefined) {
					drawnSince = 0;
					// With reduced motion the loop may be resting when the context goes: start it again.
					layer = createRibbonLayer(element, () => wake.current?.());
				}
				if (!layer) return false;
				// Ribbons that have drawn for a while are healthy: an old loss no longer counts against them.
				if (++drawnSince > 240) remade = 0;
				const moving = layer.render(
					timestamp / 1000,
					ribbonInput(cue, phase, mouth, viewRef.current.x, reduced.matches),
					strength,
				);
				if (model?.setRibbonLight?.(layer.light)) stale = true;
				return moving;
			} catch {
				if (model?.setRibbonLight?.(null)) stale = true;
				layer?.dispose();
				layer = null;
				return false;
			}
		};
		const release = () => {
			stop();
			dropRibbons();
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
			// The ribbons fly on every frame the display gives; the model keeps its own pace.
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
			// Turning the ribbons off also needs one frame, to take them away.
			if (!model || !(layer || latest.current.strength !== "off")) return;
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
					layer?.resize();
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
	}, [active, createModel, createRibbonLayer]);
	return (
		<div
			className="hiyori-avatar-background"
			ref={host}
			data-avatar-kind={kind}
			data-avatar-state={active ? "loading" : "inactive"}
			style={background ? { background } : undefined}
		>
			{backdrop?.url && (
				<div
					className="hiyori-avatar-backdrop"
					style={{ backgroundImage: `url("${backdrop.url}")` }}
				/>
			)}
			<output className="hiyori-avatar-unavailable">
				{kind === "live2d-hiyori" ? "桃瀬ひより" : "3Dモデル"}
				を読み込めませんでした。他の背景に切り替えて引き続き利用できます。
			</output>
			{kind === "live2d-hiyori" ? (
				<span className="hiyori-avatar-credit">桃瀬ひより © Live2D Inc.</span>
			) : (
				<output className="avatar-loading">3Dモデルを読み込み中…</output>
			)}
			{interactive && active && (
				<HiyoriViewControls
					threeD={kind !== "live2d-hiyori"}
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
					ribbons={ribbons}
				/>
			)}
		</div>
	);
}

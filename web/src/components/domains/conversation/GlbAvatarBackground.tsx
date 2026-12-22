import { useCallback, type ComponentProps } from "react";
import type { VowelMix } from "../../../domains/audio";
import {
	Box3,
	OrthographicCamera,
	Scene,
	SkinnedMesh,
	Vector3,
	WebGLRenderer,
	type Object3D,
} from "three";
import {
	defaultAvatarView,
	drawingRatio,
	frameGlbFigure,
	loadGlbMotions,
	solveBridge,
	type AvatarCue,
	type AvatarGait,
	type AvatarView,
	type Bridge,
	type GlbFigure,
	type LabFrame,
} from "../../../domains/avatar";
import { createAvatarShading } from "../../../domains/avatar-shader-core";
import { disposeObject, parseEmbeddedGlb } from "../glb-scene";
import { createStudioLighting } from "../studioLighting";
import { avatarShaderOptions, avatarShaders } from "./avatarShaderRegistry";
import { AvatarStage } from "./AvatarStage";

const assets = {
	"glb-batler": "/avatars/batler.glb",
	"glb-maid": "/avatars/maid.glb",
};

function avatarMood(
	time: number,
	action: AvatarCue["motion"],
	mouth: number,
	intensity: number,
	cue?: AvatarCue | null,
) {
	let pulse = 0;
	let warmth = 0;
	if (time > 0 || cue) {
		const clampedIntensity = Number.isFinite(intensity)
			? Math.min(1, Math.max(0, intensity))
			: 1;
		const speaking = cue?.speaking ?? (action === "speaking" || mouth > 0.02);
		if (action === "thinking" || speaking) {
			const wave = 0.5 - 0.5 * Math.cos(time * 2.2);
			pulse = speaking ? Math.min(1, wave * 0.65 + mouth * 0.8) : wave;
		}
		const emotion = cue?.emotion === "none" ? undefined : cue?.emotion;
		const warmEmotion =
			emotion === "warmth" ||
			emotion === "joy" ||
			emotion === "enjoyment" ||
			emotion === "shy" ||
			emotion === "relief" ||
			emotion === "admiration" ||
			action === "shy" ||
			action === "joyful";
		if (warmEmotion) {
			const scale = emotion === "shy" || action === "shy" ? 1 : 0.65;
			warmth = scale * clampedIntensity;
		}
	}
	return { pulse, warmth };
}

/** Where the figure's feet, head and face are, for the framing. */
function figureOf(model: Object3D, bounds: Box3): GlbFigure {
	const center = bounds.getCenter(new Vector3());
	const size = bounds.getSize(new Vector3());
	// The head joint is near the chin; the eyes are about a fifth of the way up to the top of the hair.
	const skull = model
		.getObjectByName("Head_JNT")
		?.getWorldPosition(new Vector3());
	return {
		bottom: bounds.min.y,
		top: bounds.max.y,
		centerX: center.x,
		width: size.x,
		faceX: skull?.x ?? center.x,
		faceY: skull
			? skull.y + 0.22 * (bounds.max.y - skull.y)
			: bounds.max.y - 0.09 * size.y,
	};
}

/** The ship under the hologram, for this framing of the figure. */
function bridgeUnder(
	{ clientWidth: width, clientHeight: height }: HTMLElement,
	figure: GlbFigure,
	framed: (aspect: number) => ReturnType<typeof frameGlbFigure>,
): Bridge {
	const frame = framed(Math.max(1, width) / Math.max(1, height));
	return solveBridge({
		width,
		height,
		horizontal: 0.5 + (figure.centerX - frame.x) / frame.width,
		feet: 0.5 + (frame.y - figure.bottom) / frame.height,
		span: frame.height,
	});
}

async function createModel(
	host: HTMLElement,
	signal: AbortSignal,
	kind: keyof typeof assets,
) {
	// Skip the discarded StrictMode mount before starting the large transfer.
	await Promise.resolve();
	signal.throwIfAborted();
	const [actors, response] = await Promise.all([
		loadGlbMotions(),
		fetch(assets[kind], { signal }),
	]);
	if (!response.ok) throw new Error("Avatar unavailable");
	const bytes = await response.arrayBuffer();
	signal.throwIfAborted();
	const asset = await parseEmbeddedGlb(bytes);
	const {
		compileAhead,
		createGlbMotion,
		createLabStage,
		createFlightStage,
		maidInstance,
		projectionFrame,
	} = actors;
	const { animations } = asset;
	let rehearse: Parameters<typeof createFlightStage>[2];
	const flight =
		kind === "glb-maid" &&
		animations.some((c) => c.name === "motion_cockpit_voyage")
			? createFlightStage(asset, avatarShaders, async (draw) =>
					rehearse?.(draw),
				)
			: undefined;
	const model = flight ? maidInstance(asset.scene) : asset.scene;
	let incident: ArrayLike<number> | null = null;
	let renderer: WebGLRenderer | undefined;
	let lights: ReturnType<typeof createStudioLighting> | undefined;
	let motion: ReturnType<typeof createGlbMotion> | undefined;
	let shadingController: ReturnType<typeof createAvatarShading> | undefined;
	let laboratory: ReturnType<typeof createLabStage> | undefined;
	function dispose() {
		flight?.dispose();
		laboratory?.dispose();
		shadingController?.dispose();
		motion?.dispose();
		lights?.dispose();
		model.traverse((node) => {
			if (node instanceof SkinnedMesh) node.skeleton.dispose();
		});
		disposeObject(model);
		renderer?.domElement.remove();
		renderer?.dispose();
		renderer?.forceContextLoss();
	}
	try {
		signal.throwIfAborted();
		const scene = new Scene();
		scene.add(model);
		model.traverse((node) => {
			if (node instanceof SkinnedMesh) node.frustumCulled = false;
		});
		// A small sideways tilt makes batler's droop distinct from its bow.
		const player = (motion = createGlbMotion(
			model,
			animations,
			kind === "glb-batler"
				? { leanScale: 1.25, chestTiltDegrees: 4 }
				: undefined,
		));
		player.update(0, "neutral", 0);
		const bounds = new Box3().setFromObject(model);
		const center = bounds.getCenter(new Vector3());
		const size = bounds.getSize(new Vector3());
		const fullRadius = Math.max(size.length() / 2, 1e-6);
		const figure = figureOf(model, bounds);
		const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, size.y * 5);
		const gl = (renderer = new WebGLRenderer({ alpha: true, antialias: true }));
		lights = createStudioLighting(gl, scene, "y", 768, "avatar");
		lights.enable(true);
		lights.prepare(model);
		const activeLights = lights;
		const setShading = (shadingController = createAvatarShading(
			model,
			avatarShaders,
			() => activeLights.getLightingState(),
		));
		lights.fit(bounds);
		gl.shadowMap.autoUpdate = true;
		const canvas = gl.domElement;
		const resize = () => {
			gl.setPixelRatio(drawingRatio(host.clientWidth, host.clientHeight, 1.5));
			gl.setSize(
				Math.max(1, host.clientWidth),
				Math.max(1, host.clientHeight),
				false,
			);
			setShading.resize(canvas.width, canvas.height);
		};
		host.append(canvas);
		resize();
		let lastFraming: { zoom: number; x: number; y: number } | undefined;
		let lastAspect = 0;
		let lastShadowKey = "";
		let currentBgColor: string | null = null;
		let gait: AvatarGait | null = null;
		let lab: LabFrame | undefined;
		const bridgeFor = (view: AvatarView) =>
			bridgeUnder(host, figure, (aspect) =>
				projectionFrame(view, aspect, figure),
			);
		let seen = defaultAvatarView;
		const rehearseHologram = () => {
			setShading("hologram");
			setShading.render({
				renderer: gl,
				scene,
				camera,
				time: 0,
				pulse: 0,
				warmth: 0,
				zoom: 1,
			});
			setShading(seen.shading);
		};
		// The cockpit and the hologram appear together, and only once nothing has to wait for them.
		rehearse = (draw) =>
			compileAhead(gl, () => {
				draw(gl, incident ?? [1, 1, 1, 0], seen.shading, bridgeFor(seen));
				rehearseHologram();
			});
		/** A hologram whatever the viewer's own choice of shading: asked for, and ready to be shown. */
		let projected = false;
		let projector: "none" | "warming" | "ready" = "none";
		return {
			canvas,
			resize,
			dispose,
			setBackgroundColor(color: string | null) {
				currentBgColor = color;
				activeLights.setBackgroundColor(color);
			},
			/** The ribbons behind the figure lend it a little of their colour. */
			setRibbonLight(light: ArrayLike<number> | null) {
				incident = light;
				return activeLights.setBackdropGlow(light);
			},
			setFlight: flight?.setFlight,
			/** Under the sea the figure is a hologram in the craft; the saved shading stays as it is. */
			setHologram(on: boolean, redraw: () => void) {
				if (on === projected) return;
				projected = on;
				if (on && projector === "none") {
					projector = "warming";
					void compileAhead(gl, rehearseHologram).then(() => {
						projector = "ready";
						if (projected && !signal.aborted) redraw();
					});
				}
			},
			bridge: flight
				? (view: AvatarView) => (flight.missing ? null : bridgeFor(view))
				: undefined,
			/** The walk behind: the figure walks along with it. */
			setGait(next: AvatarGait | null) {
				gait = next;
			},
			setLab(frame: LabFrame | undefined) {
				lab = frame;
			},
			render(
				time: number,
				action: AvatarCue["motion"],
				mouth: number,
				intensity = 1,
				view = defaultAvatarView,
				cue?: AvatarCue | null,
				vowels?: VowelMix,
			) {
				seen = view;
				const aboard = flight?.active && incident;
				const resolved = setShading.resolve(
					aboard || (projected && projector === "ready")
						? "hologram"
						: view.shading,
				);
				setShading(resolved.id);
				const { pulse, warmth } = avatarMood(
					time,
					action,
					mouth,
					intensity,
					cue,
				);
				activeLights.setMood(pulse, warmth);
				setShading.setMood(pulse, warmth);
				// The figure walks along only when the viewer has asked for it.
				player.update(
					time,
					action,
					mouth,
					intensity,
					cue,
					vowels,
					view,
					view.walk ? gait : null,
					lab?.pose,
				);
				if (lab) laboratory ??= createLabStage(scene);
				const seat = laboratory?.place(lab);
				if (seat) {
					if (lastShadowKey !== "lab") {
						canvas.style.backgroundImage = "none";
						lastShadowKey = "lab";
						lastFraming = undefined;
						activeLights.focusShadow(null);
					}
					setShading.render({
						renderer: gl,
						scene,
						camera: seat,
						time,
						pulse,
						warmth,
						zoom: 1,
					});
					return;
				}
				const aspect = canvas.width / canvas.height;
				const frame = (aboard ? projectionFrame : frameGlbFigure)(
					view,
					aspect,
					figure,
				);
				const w = frame.width;
				const h = frame.height;
				camera.position.set(frame.x, frame.y, center.z + size.y * 2);
				camera.left = -w / 2;
				camera.right = w / 2;
				camera.top = h / 2;
				camera.bottom = -h / 2;
				camera.updateProjectionMatrix();
				if (
					lastFraming?.zoom !== view.zoom ||
					lastFraming.x !== view.x ||
					lastFraming.y !== view.y ||
					lastAspect !== aspect
				) {
					if (view.zoom <= 1.25) {
						activeLights.focusShadow(null);
					} else {
						const focusTarget = new Vector3(
							Math.min(bounds.max.x, Math.max(bounds.min.x, camera.position.x)),
							Math.min(bounds.max.y, Math.max(bounds.min.y, camera.position.y)),
							center.z,
						);
						const focusRadius = Math.min(fullRadius, Math.max(w, h) * 0.62);
						activeLights.focusShadow(focusTarget, focusRadius);
					}
					lastFraming = { zoom: view.zoom, x: view.x, y: view.y };
					lastAspect = aspect;
				}
				const drawFigure = () =>
					setShading.render({
						renderer: gl,
						scene,
						camera,
						time,
						pulse,
						warmth,
						zoom: view.zoom,
					});
				if (aboard && flight) {
					canvas.style.backgroundImage = "none";
					lastShadowKey = "flight";
					flight.draw(gl, aboard, view.shading, bridgeFor(view), pulse);
					const clear = gl.autoClear;
					gl.autoClear = false;
					try {
						drawFigure();
					} finally {
						gl.autoClear = clear;
					}
					return;
				}
				const backdropShadow = activeLights.getBackdropShadow();
				const shadowKey = `${view.zoom}:${view.x}:${view.y}:${aspect}:${resolved.id}:${currentBgColor ?? ""}:${Math.round(backdropShadow.strength * 20)}:${Math.round(backdropShadow.shiftX * 10)}`;
				if (shadowKey !== lastShadowKey) {
					// Project the soles onto the transparent canvas's CSS background.
					// The browser clips the shadow along with the feet on zoom.
					const rx = (size.y * 14) / w;
					const ry = (size.y * 2.4) / h;
					const x = 100 * (0.5 + view.x) + backdropShadow.shiftX * rx * 0.25;
					const feet = 100 * (0.5 + (camera.position.y - bounds.min.y) / h);
					canvas.style.backgroundImage = setShading.footShadow(
						{
							rx,
							ry,
							x,
							feet,
							bgColor: currentBgColor,
							backdropScale: backdropShadow.strength,
						},
						resolved.id,
					);
					lastShadowKey = shadowKey;
				}
				drawFigure();
			},
		};
	} catch (error) {
		dispose();
		throw error;
	}
}

type Props = Omit<
	ComponentProps<typeof AvatarStage>,
	"createModel" | "kind" | "shaders"
> & { kind: keyof typeof assets };

export default function GlbAvatarBackground({ kind, ...props }: Props) {
	const create = useCallback(
		(host: HTMLElement, signal: AbortSignal) => createModel(host, signal, kind),
		[kind],
	);
	return (
		<AvatarStage
			{...props}
			kind={kind}
			shaders={avatarShaderOptions}
			createModel={create}
		/>
	);
}

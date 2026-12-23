import { useCallback, type ComponentProps } from "react";
import type { VowelMix } from "../../../domains/audio";
import { Box3, SkinnedMesh, Sphere, Vector3, type Object3D } from "three";
import {
	defaultAvatarView,
	drawingRatio,
	type AvatarCue,
	type AvatarGait,
	type AvatarOutfit,
	type GlbFigure,
	type LabFrame,
} from "../../../domains/avatar";
import { createAvatarShading } from "../../../domains/avatar-shader-core";
import { avatarShaderOptions, avatarShaders } from "./avatarShaderRegistry";
import { createFigureProps, type AskedLook } from "./figureProps";
import { createGlbStage, type assets } from "./glbStage";
import { AvatarStage } from "./AvatarStage";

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

type GlbStage = Awaited<ReturnType<typeof createGlbStage>>;

/** What a figure hands to the one that takes its place in other clothes. */
type Predecessor = {
	stage: GlbStage;
	asked: AskedLook;
	/** How far it has turned to walk along, 0 to 1. */
	readonly walking: number;
};
const predecessors = new WeakMap<object, Predecessor>();

/**
 * The box around the figure at rest, measured a mesh at a time so that the page goes on, and once for
 * each set of clothes: it goes over the bones of every vertex.
 */
async function measure(
	model: Object3D,
	known: Map<string, Box3>,
	pause: () => Promise<unknown>,
	signal: AbortSignal,
) {
	const meshes: SkinnedMesh[] = [];
	model.updateMatrixWorld(true);
	model.traverse((node) => {
		if (node instanceof SkinnedMesh) meshes.push(node);
	});
	let since = performance.now();
	for (const mesh of meshes) {
		if (performance.now() - since > 8) {
			await pause();
			signal.throwIfAborted();
			since = performance.now();
		}
		const box = known.get(mesh.name);
		if (box) mesh.boundingBox = box.clone();
		else {
			mesh.computeBoundingBox();
			known.set(mesh.name, mesh.boundingBox!.clone());
		}
		// Asked for its middle when drawn: that of the box will do, the vertices are not gone over again.
		mesh.boundingSphere = mesh.boundingBox!.getBoundingSphere(new Sphere());
	}
	return new Box3().setFromObject(model);
}

/**
 * The figure in the clothes chosen for it. One that takes another's place stands on the same stage
 * and is given back only once it can be shown at once in the look the other has now: until then the
 * other one stays.
 */
async function createModel(
	host: HTMLElement,
	signal: AbortSignal,
	kind: keyof typeof assets,
	worn: AvatarOutfit,
	before?: Predecessor,
) {
	// Skip the discarded StrictMode mount before starting the large transfer.
	await Promise.resolve();
	signal.throwIfAborted();
	const stage = before?.stage ?? (await createGlbStage(kind, signal));
	stage.hold();
	const { actors, gl, lights, scene, camera } = stage;
	const { createGlbMotion, maidInstance, releaseInstance, pause } = actors;
	const canvas = gl.domElement;
	let model: Object3D | undefined;
	let standing: ReturnType<typeof createFigureProps> | undefined;
	let motion: ReturnType<typeof createGlbMotion> | undefined;
	let shadingController: ReturnType<typeof createAvatarShading> | undefined;
	let ended = false;
	function dispose() {
		if (ended) return;
		ended = true;
		standing?.dispose();
		shadingController?.dispose();
		motion?.dispose();
		if (model) {
			stage.leave(model);
			if (kind === "glb-maid") releaseInstance(model);
			else
				model.traverse((node) => {
					if (node instanceof SkinnedMesh) node.skeleton.dispose();
				});
		}
		stage.release();
	}
	// Given up, it goes at once and not when what it waits for has come: it holds the stage.
	signal.addEventListener("abort", dispose);
	try {
		signal.throwIfAborted();
		const asset = await stage.dressed(worn, signal);
		signal.throwIfAborted();
		const { animations } = asset;
		const own = (model =
			kind === "glb-maid" ? maidInstance(asset.scene) : asset.scene);
		own.traverse((node) => {
			if (node instanceof SkinnedMesh) node.frustumCulled = false;
		});
		// A small sideways tilt makes batler's droop distinct from its bow.
		const player = (motion = createGlbMotion(
			own,
			animations,
			kind === "glb-batler"
				? { leanScale: 1.25, chestTiltDegrees: 4 }
				: undefined,
		));
		player.update(0, "neutral", 0);
		const bounds = await measure(own, stage.boxes(worn), pause, signal);
		const center = bounds.getCenter(new Vector3());
		const size = bounds.getSize(new Vector3());
		const fullRadius = Math.max(size.length() / 2, 1e-6);
		const figure = figureOf(own, bounds);
		lights.prepare(own);
		const setShading = (shadingController = createAvatarShading(
			own,
			avatarShaders,
			() => lights.getLightingState(),
		));
		const resize = () => {
			gl.setPixelRatio(drawingRatio(host.clientWidth, host.clientHeight, 1.5));
			gl.setSize(
				Math.max(1, host.clientWidth),
				Math.max(1, host.clientHeight),
				false,
			);
			setShading.resize(canvas.width, canvas.height);
		};
		const enter = () => {
			stage.enter(own);
			lights.fit(bounds);
			camera.far = size.y * 5;
			if (canvas.parentNode !== host) host.append(canvas);
		};
		if (before) setShading.resize(canvas.width, canvas.height);
		else {
			enter();
			resize();
		}
		let lastFraming: { zoom: number; x: number; y: number } | undefined;
		let lastAspect = 0;
		let lastShadowKey = "";
		let currentBgColor: string | null = null;
		let lab: LabFrame | undefined;
		const paint = () =>
			setShading.render({
				renderer: gl,
				scene,
				camera,
				time: 0,
				pulse: 0,
				warmth: 0,
				zoom: 1,
			});
		const props = (standing = createFigureProps({
			host,
			signal,
			stage,
			asset,
			flies:
				kind === "glb-maid" &&
				animations.some((c) => c.name === "motion_cockpit_voyage"),
			figure,
			setShading,
			paint: () => (own.parent === scene ? paint() : stage.alone(own, paint)),
		}));
		if (before) {
			await props.takeOver(before.asked);
			player.walkOn(before.walking);
		}
		const made = {
			canvas,
			resize,
			dispose,
			setBackgroundColor(color: string | null) {
				currentBgColor = color;
				lights.setBackgroundColor(color);
			},
			/** The ribbons behind the figure lend it a little of their colour. */
			setRibbonLight(light: ArrayLike<number> | null) {
				stage.incident = light;
				return lights.setBackdropGlow(light);
			},
			setFlight: props.setFlight,
			setProjection: props.setProjection,
			setVision: props.setVision,
			bridge: props.bridge,
			/** The walk behind: the figure walks along with it. */
			setGait(next: AvatarGait | null) {
				stage.gait = next;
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
				if (own.parent !== scene) enter();
				const shown = props.show(view, time);
				setShading(shown.shading);
				const { pulse, warmth } = avatarMood(
					time,
					action,
					mouth,
					intensity,
					cue,
				);
				lights.setMood(pulse, warmth);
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
					view.walk ? stage.gait : null,
					lab?.pose,
				);
				const seat = stage.placeInLab(lab);
				if (seat) {
					if (lastShadowKey !== "lab") {
						canvas.style.backgroundImage = "none";
						lastShadowKey = "lab";
						lastFraming = undefined;
						lights.focusShadow(null);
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
				const frame = shown.frame(aspect);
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
						lights.focusShadow(null);
					} else {
						const focusTarget = new Vector3(
							Math.min(bounds.max.x, Math.max(bounds.min.x, camera.position.x)),
							Math.min(bounds.max.y, Math.max(bounds.min.y, camera.position.y)),
							center.z,
						);
						const focusRadius = Math.min(fullRadius, Math.max(w, h) * 0.62);
						lights.focusShadow(focusTarget, focusRadius);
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
				// The projector throws its own light; any other figure has its shadow under it.
				if (shown.projected) {
					canvas.style.backgroundImage = "none";
					lastShadowKey = "projector";
				} else {
					const { strength, shiftX } = lights.getBackdropShadow();
					// In space there is no ground but the ship's own deck.
					const backdropScale = shown.aboard ? 1 : strength;
					const shadowKey = `${view.zoom}:${view.x}:${view.y}:${aspect}:${shown.aboard}:${shown.shading}:${currentBgColor ?? ""}:${Math.round(backdropScale * 20)}:${Math.round(shiftX * 10)}`;
					if (shadowKey !== lastShadowKey) {
						// Project the soles onto the transparent canvas's CSS background.
						// The browser clips the shadow along with the feet on zoom.
						const rx = (size.y * 14) / w;
						const ry = (size.y * 2.4) / h;
						const middle = 0.5 + (figure.centerX - camera.position.x) / w;
						const x = 100 * middle + shiftX * rx * 0.25;
						const feet = 100 * (0.5 + (camera.position.y - bounds.min.y) / h);
						canvas.style.backgroundImage = setShading.footShadow(
							{
								rx,
								ry,
								x,
								feet,
								bgColor: currentBgColor,
								backdropScale,
							},
							shown.shading,
						);
						lastShadowKey = shadowKey;
					}
				}
				shown.draw(pulse, drawFigure);
			},
		};
		predecessors.set(made, {
			stage,
			asked: props.asked,
			get walking() {
				return player.walking;
			},
		});
		return made;
	} catch (error) {
		dispose();
		throw error;
	} finally {
		signal.removeEventListener("abort", dispose);
	}
}

type Props = Omit<
	ComponentProps<typeof AvatarStage>,
	"createModel" | "kind" | "shaders"
> & { kind: keyof typeof assets };

export default function GlbAvatarBackground({
	kind,
	wardrobe,
	...props
}: Props) {
	// Only the maid has other clothes.
	const own = kind === "glb-maid" ? wardrobe : undefined;
	const worn = own?.worn ?? "maid";
	const create = useCallback(
		(host: HTMLElement, signal: AbortSignal, before?: object) =>
			createModel(host, signal, kind, worn, before && predecessors.get(before)),
		[kind, worn],
	);
	return (
		<AvatarStage
			{...props}
			kind={kind}
			wardrobe={own}
			shaders={avatarShaderOptions}
			createModel={create}
		/>
	);
}

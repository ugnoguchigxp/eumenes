import { useCallback, type ComponentProps } from "react";
import {
	Box3,
	OrthographicCamera,
	Scene,
	SkinnedMesh,
	Vector3,
	WebGLRenderer,
} from "three";
import {
	defaultAvatarView,
	loadGlbMotions,
	type AvatarCue,
} from "../../../domains/avatar";
import { disposeObject, parseEmbeddedGlb } from "../glb-scene";
import { createStudioLighting } from "../studioLighting";
import { createAvatarShading } from "./avatarShading";
import { HiyoriAvatarBackground } from "./HiyoriAvatarBackground";

const assets = {
	"glb-midnight": "/avatars/midnight.glb",
	"glb-maid": "/avatars/maid.glb",
};

async function createModel(
	host: HTMLElement,
	signal: AbortSignal,
	kind: keyof typeof assets,
) {
	// Skip the discarded StrictMode mount before starting the large transfer.
	await Promise.resolve();
	signal.throwIfAborted();
	const [{ createGlbMotion }, response] = await Promise.all([
		loadGlbMotions(),
		fetch(assets[kind], { signal }),
	]);
	if (!response.ok) throw new Error("Avatar unavailable");
	const bytes = await response.arrayBuffer();
	signal.throwIfAborted();
	const { scene: model, animations } = await parseEmbeddedGlb(bytes);
	let renderer: WebGLRenderer | undefined;
	let lights: ReturnType<typeof createStudioLighting> | undefined;
	let motion: ReturnType<typeof createGlbMotion> | undefined;
	function dispose() {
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
		const player = (motion = createGlbMotion(model, animations));
		player.update(0, "neutral", 0);
		const bounds = new Box3().setFromObject(model);
		const center = bounds.getCenter(new Vector3());
		const size = bounds.getSize(new Vector3());
		const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, size.y * 5);
		const gl = (renderer = new WebGLRenderer({ alpha: true, antialias: true }));
		gl.setPixelRatio(Math.min(devicePixelRatio, 1.5));
		lights = createStudioLighting(gl, scene, "y", 768, "avatar");
		lights.enable(true);
		lights.prepare(model);
		const setShading = createAvatarShading(model);
		lights.fit(bounds);
		gl.shadowMap.autoUpdate = true;
		const canvas = gl.domElement;
		const resize = () =>
			gl.setSize(
				Math.max(1, host.clientWidth),
				Math.max(1, host.clientHeight),
				false,
			);
		host.append(canvas);
		resize();
		let lastFraming: { zoom: number; x: number; y: number } | undefined;
		let lastAspect = 0;
		return {
			canvas,
			resize,
			dispose,
			setBackgroundColor: lights.setBackgroundColor,
			render(
				time: number,
				action: AvatarCue["motion"],
				mouth: number,
				intensity = 1,
				view = defaultAvatarView,
				cue?: AvatarCue | null,
			) {
				setShading(view.shading);
				player.update(time, action, mouth, intensity, cue);
				const aspect = canvas.width / canvas.height;
				const full = 1.08 * Math.max(size.y, size.x / aspect);
				const h = full / view.zoom;
				const w = h * aspect;
				// Preserve headroom as we zoom from shoes-to-hair to chest-up.
				const y = center.y + Math.max(0, size.y - h / 1.08) / 2;
				camera.position.set(
					center.x - view.x * w,
					y + view.y * h,
					center.z + size.y * 2,
				);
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
					// Project the soles onto the transparent canvas's CSS background.
					// The browser clips the shadow along with the feet on zoom.
					const x = 100 * (0.5 + view.x);
					const feet = 100 * (0.5 + (camera.position.y - bounds.min.y) / h);
					const rx = (size.y * 14) / w;
					const ry = (size.y * 2.4) / h;
					canvas.style.backgroundImage = `radial-gradient(ellipse ${rx}% ${ry}% at ${x}% ${feet}%, #06071180, #06071140 45%, transparent)`;
					lastFraming = { zoom: view.zoom, x: view.x, y: view.y };
					lastAspect = aspect;
				}
				gl.render(scene, camera);
			},
		};
	} catch (error) {
		dispose();
		throw error;
	}
}

type Props = Omit<
	ComponentProps<typeof HiyoriAvatarBackground>,
	"createModel" | "kind"
> & { kind: keyof typeof assets };

export default function GlbAvatarBackground({ kind, ...props }: Props) {
	const create = useCallback(
		(host: HTMLElement, signal: AbortSignal) => createModel(host, signal, kind),
		[kind],
	);
	return <HiyoriAvatarBackground {...props} kind={kind} createModel={create} />;
}

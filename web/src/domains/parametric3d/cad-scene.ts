import {
	AmbientLight,
	Box3,
	Color,
	DirectionalLight,
	DoubleSide,
	EdgesGeometry,
	HemisphereLight,
	LineBasicMaterial,
	LineSegments,
	Mesh,
	MeshStandardMaterial,
	Object3D,
	OrthographicCamera,
	PerspectiveCamera,
	Plane,
	Raycaster,
	Scene,
	Vector2,
	Vector3,
	WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
	disposeObject,
	parseEmbeddedGlb,
} from "../../components/domains/glb-scene";
import {
	createStudioLighting,
	studioBackground,
} from "../../components/domains/studioLighting";
import { createCadGuides, type CadGuideFlags } from "./cad-guides";

/**
 * A CAD-style viewer for Forma models. Forma writes Z-up millimetres; its GLB is
 * glTF's Y-up metres, so the model is scaled to millimetres and every label is
 * given back in Forma's axes (X = x, Y = -z, Z = y in three.js).
 */
export type CadStyle = "shaded" | "edges" | "wireframe" | "xray";
export type CadView = "iso" | "front" | "back" | "right" | "left" | "top";
export type CadProjection = "perspective" | "orthographic";
export type CadBackground = "light" | "dark";

type Point = [number, number, number];
export type CadCamera = { position: Point; target: Point; right: Point };
const millimeters = ({ x, y, z }: Vector3): Point =>
	[x, -z, y].map((n) => Number(n.toFixed(6))) as Point;
function cameraState(
	camera: PerspectiveCamera | OrthographicCamera,
	target: Vector3,
): CadCamera {
	return {
		position: millimeters(camera.position),
		target: millimeters(target),
		right: millimeters(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion)),
	};
}
export type CadScene = {
	readonly studio: boolean;
	show(
		glb: ArrayBuffer,
		partNames: string[],
		load?: {
			signal: AbortSignal;
			onCamera?: ((camera: CadCamera) => void) | undefined;
		},
	): Promise<string[]>;
	setStyle(style: CadStyle): void;
	setView(view: CadView): void;
	setProjection(projection: CadProjection): void;
	setBackground(background: CadBackground): void;
	setHidden(names: string[]): void;
	setSelected(name: string | null): void;
	setGuides(guides: {
		grid: boolean;
		dimensions: boolean;
		axes: boolean;
	}): void;
	/** Keeps the part of the model below this fraction (0..1) of its height. */
	setSection(fraction: number | null): void;
	dispose(): void;
};

const BACKGROUNDS: Record<CadBackground, number> = {
	light: 0xeef0f4,
	dark: 0x16181d,
};
const SELECT = new Color(0xffb020);

type Part = {
	name: string;
	mesh: Mesh;
	material: MeshStandardMaterial;
	edges: LineSegments;
	color: Color;
};

/** Gives each GLB mesh its part's colour, a CAD material and feature edges. */
function adoptParts(
	model: Object3D,
	partNames: string[],
	colors: (index: number) => string,
	sourceMaterials = false,
): Part[] {
	const found: Part[] = [];
	model.traverse((node) => {
		if (!(node instanceof Mesh)) return;
		const name =
			(sourceMaterials && node.userData.name) ||
			node.name ||
			node.parent?.name ||
			`part${found.length + 1}`;
		const index = partNames.indexOf(name);
		const source =
			sourceMaterials && node.material instanceof MeshStandardMaterial
				? node.material
				: null;
		const color = source
			? source.color.clone()
			: new Color(colors(index >= 0 ? index : partNames.length + found.length));
		const material =
			source?.clone() ??
			new MeshStandardMaterial({ color, metalness: 0.05, roughness: 0.55 });
		material.side = DoubleSide;
		material.clipShadows = true;
		material.polygonOffset = true;
		material.polygonOffsetFactor = 1;
		material.polygonOffsetUnits = 1;
		for (const old of Array.isArray(node.material)
			? node.material
			: [node.material])
			old.dispose();
		node.material = material;
		const edges = new LineSegments(
			new EdgesGeometry(node.geometry, 25),
			new LineBasicMaterial({ color: 0x1d2230 }),
		);
		node.add(edges);
		found.push({ name, mesh: node, material, edges, color });
	});
	return found;
}

/** Applies the display style, selection, visibility and section to every part. */
function paintParts(
	parts: Part[],
	state: {
		style: CadStyle;
		selected: string | null;
		hidden: Set<string>;
		background: CadBackground;
		planes: Plane[];
		preserveColor: boolean;
	},
) {
	const { style, selected, hidden, background, planes } = state;
	for (const part of parts) {
		const isSelected = selected === part.name;
		const dimmed = selected !== null && !isSelected;
		const material = part.material;
		material.color.copy(
			isSelected && !state.preserveColor ? SELECT : part.color,
		);
		material.wireframe = style === "wireframe";
		material.transparent = style === "xray" || dimmed;
		material.opacity = style === "xray" ? 0.35 : dimmed ? 0.55 : 1;
		material.depthWrite = !material.transparent;
		material.clippingPlanes = planes;
		material.needsUpdate = true;
		const edgeMaterial = part.edges.material as LineBasicMaterial;
		edgeMaterial.color.set(
			isSelected && state.preserveColor
				? SELECT
				: background === "dark"
					? 0xe6e9ef
					: isSelected
						? 0x7a4a00
						: 0x1d2230,
		);
		edgeMaterial.clippingPlanes = planes;
		edgeMaterial.needsUpdate = true;
		part.edges.visible = style === "edges" || style === "xray";
		part.mesh.visible = !hidden.has(part.name);
	}
}

// Directions are three.js vectors for Forma's named views (Z-up, front = looking along +Y).
const VIEWS: Record<CadView, Vector3> = {
	iso: new Vector3(1, 0.85, 1),
	front: new Vector3(0, 0, 1),
	back: new Vector3(0, 0, -1),
	right: new Vector3(1, 0, 0),
	left: new Vector3(-1, 0, 0),
	top: new Vector3(0, 1, 0.0001),
};

function fitViews(
	box: Box3,
	direction: Vector3,
	perspective: PerspectiveCamera,
	orthographic: OrthographicCamera,
	controls: OrbitControls<PerspectiveCamera | OrthographicCamera>,
) {
	const center = box.getCenter(new Vector3());
	const radius = Math.max(box.getSize(new Vector3()).length() / 2, 1);
	const distance =
		(radius / Math.sin((perspective.fov * Math.PI) / 360)) * 1.15;
	for (const cam of [perspective, orthographic]) {
		cam.position
			.copy(center)
			.add(direction.clone().normalize().multiplyScalar(distance));
		cam.near = distance / 100;
		cam.far = distance * 100;
	}
	const aspect = perspective.aspect || 1;
	const half = radius * 1.2;
	orthographic.top = half;
	orthographic.bottom = -half;
	orthographic.left = -half * aspect;
	orthographic.right = half * aspect;
	orthographic.zoom = 1;
	perspective.updateProjectionMatrix();
	orthographic.updateProjectionMatrix();
	controls.target.copy(center);
	controls.minDistance = distance / 20;
	controls.maxDistance = distance * 20;
	// Orthographic zoom stands for distance: zoom 1 is the fitted distance.
	controls.minZoom = 1 / 20;
	controls.maxZoom = 20;
	return { radius, fitted: distance };
}

function createCadLights(scene: Scene, renderer: WebGLRenderer) {
	scene.add(
		new AmbientLight(0xffffff, 0.55),
		new HemisphereLight(0xffffff, 0x556070, 1.1),
	);
	const key = new DirectionalLight(0xffffff, 2);
	const fill = new DirectionalLight(0xffffff, 0.8);
	scene.add(key, fill);
	const studio = createStudioLighting(renderer, scene);
	return { key, fill, studio };
}

/** Draws only on change (orbit, load, resize, setting), so an idle viewer costs nothing. */
export function createCadScene(
	container: HTMLElement,
	options: {
		background: CadBackground;
		colors: (index: number) => string;
		onPick(name: string | null): void;
		/** The grid spacing in mm whenever the guides change (null: no grid). */
		onGrid(step: number | null): void;
		sourceMaterials?: boolean;
	},
): CadScene {
	const renderer = new WebGLRenderer({ antialias: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.localClippingEnabled = true;
	const canvas = renderer.domElement;
	canvas.className = "parametric3d-canvas";
	container.append(canvas);
	const overlay = document.createElement("div");
	overlay.className = "parametric3d-overlay";
	overlay.dataset.background = options.background;
	container.append(overlay);

	const scene = new Scene();
	let background = options.background;
	scene.background = new Color(BACKGROUNDS[background]);
	const { key, fill, studio } = createCadLights(scene, renderer);
	function updateBackground() {
		scene.background = new Color(
			studio.enabled && background === "dark"
				? studioBackground
				: BACKGROUNDS[background],
		);
	}

	const perspective = new PerspectiveCamera(35, 1, 0.1, 1e6);
	const orthographic = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1e6);
	let camera: PerspectiveCamera | OrthographicCamera = perspective;
	const controls = new OrbitControls<PerspectiveCamera | OrthographicCamera>(
		camera,
		canvas,
	);
	controls.screenSpacePanning = true;

	const root = new Object3D();
	scene.add(root);
	const guideLayer = createCadGuides(scene, overlay);
	let parts: Part[] = [];
	let style: CadStyle | undefined;
	let hidden = new Set<string>();
	let selected: string | null = null;
	let shownGuides: CadGuideFlags | undefined;
	let section: number | null = null;
	const clip = new Plane(new Vector3(0, -1, 0), 0);
	let bounds = new Box3();
	let radius = 50;
	let fitted = 100;
	let disposed = false;
	let reportCamera: ((value: CadCamera) => void) | undefined;

	const render = () => {
		if (disposed) return;
		// The key light follows the camera so faces never fall into full shadow.
		key.position.copy(camera.position).add(new Vector3(radius, radius * 2, 0));
		fill.position.copy(camera.position).multiplyScalar(-1);
		renderer.render(scene, camera);
		guideLayer.place(camera, canvas.clientWidth, canvas.clientHeight);
		reportCamera?.(cameraState(camera, controls.target));
	};
	controls.addEventListener("change", render);

	const resize = () => {
		const width = Math.max(container.clientWidth, 1);
		const height = Math.max(container.clientHeight, 1);
		renderer.setSize(width, height, false);
		perspective.aspect = width / height;
		perspective.updateProjectionMatrix();
		const half = orthographic.top;
		orthographic.left = -half * (width / height);
		orthographic.right = half * (width / height);
		orthographic.updateProjectionMatrix();
		render();
	};
	const observer =
		typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
	observer?.observe(container);

	function visibleBounds() {
		const box = new Box3();
		for (const part of parts)
			if (!hidden.has(part.name)) box.expandByObject(part.mesh);
		return box.isEmpty() ? bounds.clone() : box;
	}
	function buildGuides() {
		const step = guideLayer.build(
			parts.length ? visibleBounds() : null,
			Math.min(bounds.min.y, 0),
			background,
			shownGuides ?? {
				grid: !studio.enabled,
				dimensions: !studio.enabled,
				axes: !studio.enabled,
			},
		);
		options.onGrid(step);
	}
	function applyMaterials() {
		clip.constant =
			section === null
				? Infinity
				: bounds.min.y + (bounds.max.y - bounds.min.y) * section;
		paintParts(parts, {
			style: style ?? (studio.enabled ? "shaded" : "edges"),
			selected,
			hidden,
			background,
			planes: section === null ? [] : [clip],
			preserveColor: !!options.sourceMaterials,
		});
	}

	function placeCamera(direction: Vector3) {
		({ radius, fitted } = fitViews(
			visibleBounds(),
			direction,
			perspective,
			orthographic,
			controls,
		));
		controls.update();
		render();
	}
	// A click (not a drag) picks the part under the pointer; empty space clears the pick.
	const down = new Vector2();
	const raycaster = new Raycaster();
	const onPointerDown = (event: PointerEvent) =>
		down.set(event.clientX, event.clientY);
	const onPointerUp = (event: PointerEvent) => {
		// Only the primary button picks; right/middle drags pan and must keep the pick.
		if (event.button !== 0) return;
		if (down.distanceTo(new Vector2(event.clientX, event.clientY)) > 4) return;
		const rect = canvas.getBoundingClientRect();
		const pointer = new Vector2(
			((event.clientX - rect.left) / rect.width) * 2 - 1,
			-((event.clientY - rect.top) / rect.height) * 2 + 1,
		);
		raycaster.setFromCamera(pointer, camera);
		const meshes = parts.filter((p) => p.mesh.visible).map((p) => p.mesh);
		const hits = raycaster
			.intersectObjects(meshes, false)
			.filter(
				(hit) => section === null || clip.distanceToPoint(hit.point) >= 0,
			);
		const hit = parts.find((part) => part.mesh === hits[0]?.object);
		options.onPick(hit?.name ?? null);
	};
	canvas.addEventListener("pointerdown", onPointerDown);
	canvas.addEventListener("pointerup", onPointerUp);

	function release() {
		for (const part of parts) {
			part.edges.geometry.dispose();
			(part.edges.material as LineBasicMaterial).dispose();
		}
		for (const child of root.children.slice()) {
			root.remove(child);
			disposeObject(child);
		}
		parts = [];
	}

	resize();
	return {
		get studio() {
			return studio.enabled;
		},
		async show(glb, partNames, load) {
			const gltf = await parseEmbeddedGlb(glb);
			if (disposed || load?.signal.aborted) {
				disposeObject(gltf.scene);
				return [];
			}
			const retainView =
				!!reportCamera &&
				parts.length === partNames.length &&
				parts.every((p) => partNames.includes(p.name));
			reportCamera = load?.onCamera;
			release();
			const model = gltf.scene;
			model.scale.setScalar(1000);
			root.add(model);
			model.updateMatrixWorld(true);
			const found = adoptParts(
				model,
				partNames,
				options.colors,
				options.sourceMaterials,
			);
			parts = found;
			bounds = new Box3().setFromObject(model);
			studio.enable(parts.some((p) => p.material.map !== null));
			if (studio.enabled) {
				studio.fit(bounds);
				studio.prepare(model);
			}
			updateBackground();
			applyMaterials();
			buildGuides();
			if (retainView) render();
			else placeCamera(studio.enabled ? VIEWS.front : VIEWS.iso);
			return found.map((part) => part.name);
		},
		setStyle(next) {
			style = next;
			applyMaterials();
			render();
		},
		setView(view) {
			placeCamera(VIEWS[view]);
		},
		setProjection(projection) {
			const next = projection === "perspective" ? perspective : orthographic;
			if (next === camera) return;
			// Keep the apparent scale: orthographic zoom and perspective distance map
			// to each other through the fitted distance.
			const offset = camera.position.clone().sub(controls.target);
			if (next === orthographic) {
				orthographic.zoom = fitted / Math.max(offset.length(), 1e-6);
				next.position.copy(camera.position);
			} else {
				next.position
					.copy(controls.target)
					.add(offset.setLength(fitted / Math.max(orthographic.zoom, 1e-6)));
			}
			next.quaternion.copy(camera.quaternion);
			next.updateProjectionMatrix();
			camera = next;
			controls.object = camera;
			controls.update();
			render();
		},
		setBackground(next) {
			background = next;
			updateBackground();
			overlay.dataset.background = next;
			applyMaterials();
			buildGuides();
			render();
		},
		setHidden(names) {
			// The host supplies fresh arrays even when only the camera changed.
			if (
				hidden.size === names.length &&
				names.every((name) => hidden.has(name))
			)
				return;
			hidden = new Set(names);
			renderer.shadowMap.needsUpdate = true;
			applyMaterials();
			buildGuides();
			render();
		},
		setSelected(name) {
			if (selected === name) return;
			selected = name;
			applyMaterials();
			render();
		},
		setGuides(next) {
			shownGuides = next;
			buildGuides();
			render();
		},
		setSection(fraction) {
			if (section === fraction) return;
			section = fraction;
			renderer.shadowMap.needsUpdate = true;
			applyMaterials();
			render();
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			observer?.disconnect();
			canvas.removeEventListener("pointerdown", onPointerDown);
			canvas.removeEventListener("pointerup", onPointerUp);
			controls.dispose();
			guideLayer.dispose();
			release();
			studio.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			canvas.remove();
			overlay.remove();
		},
	};
}

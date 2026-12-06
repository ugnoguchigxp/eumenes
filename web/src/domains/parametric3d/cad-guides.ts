import {
	BufferGeometry,
	Float32BufferAttribute,
	GridHelper,
	LineBasicMaterial,
	LineSegments,
	Object3D,
	Vector3,
	type Box3,
	type Camera,
	type Scene,
} from "three";

export type CadGuideFlags = {
	grid: boolean;
	dimensions: boolean;
	axes: boolean;
};
type Background = "light" | "dark";

const GRID_COLORS: Record<Background, [number, number]> = {
	light: [0x9aa1ad, 0xd3d7de],
	dark: [0x4a505c, 0x2a2e36],
};
const AXIS_COLORS = { x: 0xe0474c, y: 0x3fae5a, z: 0x3d7be0 };

/** Grid spacing in mm: at most 20 cells across the model's footprint. */
export function gridStep(span: number) {
	for (const step of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000])
		if (span / step <= 20) return step;
	return 1000;
}
const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString("ja-JP");

/**
 * The measuring guides of the CAD viewer: a millimetre grid on the floor, Forma's
 * axes (X red, Y green, Z blue; Z-up) and the overall dimensions of the visible
 * parts. Text labels are DOM elements over the canvas, placed after each render.
 */
export function createCadGuides(scene: Scene, overlay: HTMLElement) {
	const group = new Object3D();
	scene.add(group);
	const labels: Array<{ element: HTMLElement; at: Vector3 }> = [];

	function clear() {
		for (const child of group.children.slice()) {
			group.remove(child);
			if (child instanceof LineSegments) {
				child.geometry.dispose();
				(child.material as LineBasicMaterial).dispose();
			}
		}
		for (const label of labels) label.element.remove();
		labels.length = 0;
	}
	function label(text: string, at: Vector3, kind: string) {
		const element = document.createElement("span");
		element.className = `parametric3d-label parametric3d-label-${kind}`;
		element.textContent = text;
		overlay.append(element);
		labels.push({ element, at });
	}
	function line(points: Vector3[], color: number) {
		const geometry = new BufferGeometry();
		geometry.setAttribute(
			"position",
			new Float32BufferAttribute(
				points.flatMap((p) => [p.x, p.y, p.z]),
				3,
			),
		);
		const segments = new LineSegments(
			geometry,
			new LineBasicMaterial({ color, depthTest: false }),
		);
		segments.renderOrder = 10;
		group.add(segments);
	}
	function grid(
		box: Box3,
		size: Vector3,
		floor: number,
		background: Background,
	) {
		const span = Math.max(size.x, size.z, 10) * 1.6;
		const step = gridStep(span);
		const cells = Math.ceil(span / step / 2) * 2;
		const [major, minor] = GRID_COLORS[background];
		const helper = new GridHelper(cells * step, cells, major, minor);
		helper.position.set(
			Math.round((box.min.x + box.max.x) / 2 / step) * step,
			floor,
			Math.round((box.min.z + box.max.z) / 2 / step) * step,
		);
		const material = helper.material as LineBasicMaterial;
		material.transparent = true;
		material.opacity = 0.8;
		group.add(helper);
		return step;
	}
	function axes(size: Vector3, floor: number) {
		const length = Math.max(size.x, size.y, size.z, 10) * 0.35;
		const origin = new Vector3(0, floor, 0);
		// three.js is Y-up; Forma's Y runs along three.js -Z and its Z along +Y.
		const directions: Array<[string, Vector3, number]> = [
			["x", new Vector3(1, 0, 0), AXIS_COLORS.x],
			["y", new Vector3(0, 0, -1), AXIS_COLORS.y],
			["z", new Vector3(0, 1, 0), AXIS_COLORS.z],
		];
		for (const [name, direction, color] of directions) {
			line([origin, origin.clone().addScaledVector(direction, length)], color);
			label(
				name.toUpperCase(),
				origin.clone().addScaledVector(direction, length * 1.08),
				`axis-${name}`,
			);
		}
	}
	function dimensions(box: Box3, size: Vector3, background: Background) {
		const { min, max } = box;
		const gap = Math.max(size.x, size.y, size.z) * 0.06;
		const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
		// X along the front-bottom edge, Forma Y along the right-bottom edge, Z up the front-left edge.
		const xa = v(min.x, min.y, max.z + gap);
		const xb = v(max.x, min.y, max.z + gap);
		const ya = v(max.x + gap, min.y, max.z);
		const yb = v(max.x + gap, min.y, min.z);
		const za = v(min.x - gap, min.y, max.z + gap);
		const zb = v(min.x - gap, max.y, max.z + gap);
		line(
			[
				xa,
				xb,
				v(min.x, min.y, max.z),
				xa,
				v(max.x, min.y, max.z),
				xb,
				ya,
				yb,
				v(max.x, min.y, max.z),
				ya,
				v(max.x, min.y, min.z),
				yb,
				za,
				zb,
				v(min.x, max.y, max.z),
				zb,
			],
			background === "dark" ? 0xd8dce4 : 0x39404d,
		);
		const mid = (a: Vector3, b: Vector3) =>
			a.clone().add(b).multiplyScalar(0.5);
		label(`X ${fmt(size.x)}`, mid(xa, xb), "dim");
		label(`Y ${fmt(size.z)}`, mid(ya, yb), "dim");
		label(`Z ${fmt(size.y)}`, mid(za, zb), "dim");
	}

	return {
		/**
		 * Rebuilds the guides for the visible parts' box (null: nothing shown) and
		 * returns the grid spacing in mm when a grid is drawn.
		 */
		build(
			box: Box3 | null,
			floor: number,
			background: Background,
			flags: CadGuideFlags,
		): number | null {
			clear();
			if (!box) return null;
			const size = box.getSize(new Vector3());
			const step = flags.grid ? grid(box, size, floor, background) : null;
			if (flags.axes) axes(size, floor);
			if (flags.dimensions) dimensions(box, size, background);
			return step;
		},
		/** Moves every label to its point's place on screen for the camera just drawn. */
		place(camera: Camera, width: number, height: number) {
			for (const label of labels) {
				const point = label.at.clone().project(camera);
				label.element.hidden = point.z >= 1 || point.z <= -1;
				label.element.style.transform = `translate(-50%, -50%) translate(${
					((point.x + 1) / 2) * width
				}px, ${((1 - point.y) / 2) * height}px)`;
			}
		},
		dispose() {
			clear();
			scene.remove(group);
		},
	};
}

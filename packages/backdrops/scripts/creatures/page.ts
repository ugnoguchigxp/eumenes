import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
const W = 720,
	H = 405;
const r = new THREE.WebGLRenderer({
	antialias: true,
	preserveDrawingBuffer: true,
});
r.setSize(W, H);
document.body.append(r.domElement);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<any>>();
const dirs: Record<string, [number, number, number]> = {
	side: [0.05, 0.12, 1],
	side2: [0.05, 0.12, -1],
	front: [0.95, 0.18, 0.5],
	face: [1, 0.05, 0.02],
	top: [0.2, 1, 0.35],
	flat: [0, 1, 0.001],
	below: [0.3, -0.75, 0.6],
	back: [-0.9, 0.25, 0.55],
	head: [0.75, 0.05, 0.65],
	high: [0.5, 0.6, 0.8],
};
type Shot = {
	src: string;
	view: string;
	far?: boolean;
	clip?: string;
	at?: number;
	zoom?: number;
	aim?: [number, number, number];
	look?: "grey" | "wire";
	yaw?: number;
};
/** One picture. `at`: 0..1 through the clip. `zoom`: how much of the picture's width the animal fills (1 all). `aim`: what to look at, in the animal's own measure. */
(window as any).shot = async (o: Shot) => {
	if (!cache.has(o.src)) cache.set(o.src, loader.loadAsync(o.src));
	const g = await cache.get(o.src)!;
	const s = new THREE.Scene();
	s.background = new THREE.Color(0x3a4a55);
	s.add(new THREE.HemisphereLight(0xdfeaf2, 0x50463c, 1.6));
	const d = new THREE.DirectionalLight(0xffffff, 2.2);
	d.position.set(1, 2, 1.4);
	s.add(d);
	const root = g.scene as THREE.Object3D;
	s.add(root);
	const mixer = new THREE.AnimationMixer(root);
	const clip = o.clip
		? g.animations.find((a: any) => a.name === o.clip)
		: g.animations[0];
	if (o.clip && !clip)
		throw Error(`no clip ${o.clip}: ${g.animations.map((a: any) => a.name)}`);
	let mesh: any;
	const swapped: [any, any][] = [];
	root.traverse((x: any) => {
		if (!x.isMesh) return;
		const far = x.name.endsWith("_far") || x.geometry.name.endsWith("_far");
		x.visible = far === !!o.far;
		x.frustumCulled = false;
		if (x.visible) mesh ??= x;
		if (o.look) {
			swapped.push([x, x.material]);
			x.material = new THREE.MeshStandardMaterial({
				color: 0x9aa4ab,
				roughness: 0.7,
				wireframe: o.look === "wire",
				side: x.material.side,
			});
		}
	});
	if (!mesh) throw Error("no mesh to show");
	mixer.stopAllAction();
	root.updateMatrixWorld(true);
	const box = new THREE.Box3();
	root.traverse((x: any) => {
		if (x.isMesh && x.visible) {
			if (x.isSkinnedMesh) {
				x.computeBoundingBox();
				box.union(x.boundingBox.clone().applyMatrix4(x.matrixWorld));
			} else box.expandByObject(x);
		}
	});
	if (clip) {
		mixer.clipAction(clip).play();
		mixer.setTime((o.at ?? 0) * clip.duration);
	}
	root.updateMatrixWorld(true);
	const c = box.getCenter(new THREE.Vector3()),
		size = box.getSize(new THREE.Vector3());
	const cam = new THREE.PerspectiveCamera(26, W / H, 0.001, 100);
	const dir = new THREE.Vector3(...dirs[o.view]!).normalize();
	// Fit the box as it is seen from here.
	const right = new THREE.Vector3()
			.crossVectors(new THREE.Vector3(0, 1, 0), dir)
			.normalize(),
		up = new THREE.Vector3().crossVectors(dir, right);
	const span = (a: THREE.Vector3) =>
		Math.abs(a.x) * size.x + Math.abs(a.y) * size.y + Math.abs(a.z) * size.z;
	const tall = 2 * Math.tan((26 * Math.PI) / 360);
	const away =
		Math.max(span(up) / tall, span(right) / (tall * (W / H))) /
			(o.zoom ?? 0.88) +
		span(dir) * 0.35;
	const at = o.aim ? new THREE.Vector3(...o.aim) : c;
	cam.position.copy(at).add(dir.multiplyScalar(away));
	cam.lookAt(at);
	r.render(s, cam);
	for (const [x, m] of swapped) x.material = m;
	mixer.stopAllAction();
	mixer.uncacheRoot(root);
	return {
		url: r.domElement.toDataURL("image/png"),
		size: size.toArray().map((v) => +v.toFixed(3)),
		centre: c.toArray().map((v) => +v.toFixed(3)),
		clips: g.animations.map((a: any) => a.name),
	};
};

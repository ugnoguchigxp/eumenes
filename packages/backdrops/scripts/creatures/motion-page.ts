import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
/** 全種類を1枚の升目に並べ、three.js の普通の再生で、実際の速さのまま動かす。 */
const r = new THREE.WebGLRenderer({
	antialias: true,
	preserveDrawingBuffer: true,
});
document.body.append(r.domElement);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
type Cell = {
	scene: THREE.Scene;
	cam: THREE.PerspectiveCamera;
	mixer?: THREE.AnimationMixer;
};
const cells: Cell[] = [];
let cols = 6,
	w = 320,
	h = 180;
(window as any).load = async (
	ids: string[],
	c: number,
	cw: number,
	ch: number,
) => {
	cols = c;
	w = cw;
	h = ch;
	r.setSize(cols * w, Math.ceil(ids.length / cols) * h);
	for (const id of ids) {
		const g: any = await loader.loadAsync(`/glb/${id}.glb`),
			scene = new THREE.Scene();
		scene.background = new THREE.Color(0x3a4a55);
		scene.add(new THREE.HemisphereLight(0xdfeaf2, 0x50463c, 1.6));
		const d = new THREE.DirectionalLight(0xffffff, 2.2);
		d.position.set(1, 2, 1.4);
		scene.add(d);
		scene.add(g.scene);
		const box = new THREE.Box3();
		g.scene.updateMatrixWorld(true);
		g.scene.traverse((x: any) => {
			if (!x.isMesh) return;
			x.frustumCulled = false;
			x.visible = !x.name.endsWith("_far");
			if (!x.visible) return;
			if (x.isSkinnedMesh) {
				x.computeBoundingBox();
				box.union(x.boundingBox.clone().applyMatrix4(x.matrixWorld));
			} else box.expandByObject(x);
		});
		const at = box.getCenter(new THREE.Vector3()),
			size = box.getSize(new THREE.Vector3()),
			dir = new THREE.Vector3(0.55, 0.32, 0.85).normalize();
		const right = new THREE.Vector3()
				.crossVectors(new THREE.Vector3(0, 1, 0), dir)
				.normalize(),
			up = new THREE.Vector3().crossVectors(dir, right);
		const span = (a: THREE.Vector3) =>
				Math.abs(a.x) * size.x +
				Math.abs(a.y) * size.y +
				Math.abs(a.z) * size.z,
			tall = 2 * Math.tan((26 * Math.PI) / 360);
		const cam = new THREE.PerspectiveCamera(26, w / h, 0.001, 100);
		cam.position
			.copy(at)
			.add(
				dir
					.clone()
					.multiplyScalar(
						Math.max(span(up) / tall, span(right) / (tall * (w / h))) / 0.8 +
							span(dir) * 0.35,
					),
			);
		cam.lookAt(at);
		let mixer: THREE.AnimationMixer | undefined;
		if (g.animations[0]) {
			mixer = new THREE.AnimationMixer(g.scene);
			mixer.clipAction(g.animations[0]).play();
		}
		cells.push({ scene, cam, mixer });
	}
};
(window as any).frame = (t: number) => {
	r.setScissorTest(true);
	const rows = Math.ceil(cells.length / cols);
	for (const [i, c] of cells.entries()) {
		c.mixer?.setTime(t);
		const x = (i % cols) * w,
			y = (rows - 1 - Math.floor(i / cols)) * h;
		r.setViewport(x, y, w, h);
		r.setScissor(x, y, w, h);
		r.render(c.scene, c.cam);
	}
	return r.domElement.toDataURL("image/jpeg", 0.92);
};

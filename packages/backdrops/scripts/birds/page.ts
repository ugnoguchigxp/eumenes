import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
const r = new THREE.WebGLRenderer({
	antialias: true,
	preserveDrawingBuffer: true,
});
document.body.append(r.domElement);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
	cache = new Map<string, Promise<any>>();
const views: Record<string, [number, number, number]> = {
	side: [0, 0.08, 1],
	front: [1, 0.1, 0.02],
	quarter: [0.8, 0.35, 0.75],
	top: [0, 1, 0.001],
	below: [0.001, -1, 0.001],
	back: [-0.75, 0.45, 0.7],
	under: [0.55, -0.6, 0.6],
	low: [0.3, -0.25, 1],
};
/** 1枚：動き clip の at（0..1）。wide はメートルで、横に写る幅。aim は見る所。 */
(window as any).shot = async (o: {
	src: string;
	view: string;
	clip: string;
	at: number;
	wide: number;
	aim: [number, number, number];
	w: number;
	h: number;
	sky?: string;
	wire?: boolean;
}) => {
	if (!cache.has(o.src)) cache.set(o.src, loader.loadAsync(o.src));
	const g = await cache.get(o.src)!,
		s = new THREE.Scene();
	r.setSize(o.w, o.h);
	s.background = new THREE.Color(o.sky ?? "#8fa3b0");
	s.add(new THREE.HemisphereLight(0xe6eef5, 0xa4a29c, 2.0));
	const sun = new THREE.DirectionalLight(0xfff4e2, 2.4);
	sun.position.set(0.8, 2, 1.2);
	s.add(sun);
	s.add(g.scene);
	g.scene.traverse((x: any) => {
		if (x.isMesh) {
			x.frustumCulled = false;
			x.material.wireframe = !!o.wire;
		}
	});
	const mixer = new THREE.AnimationMixer(g.scene),
		clip = g.animations.find((a: any) => a.name === o.clip);
	mixer.clipAction(clip).play();
	mixer.setTime(Math.min(0.9999, o.at) * clip.duration);
	g.scene.updateMatrixWorld(true);
	const cam = new THREE.PerspectiveCamera(20, o.w / o.h, 0.01, 100),
		dir = new THREE.Vector3(...views[o.view]!).normalize(),
		at = new THREE.Vector3(...o.aim);
	cam.position
		.copy(at)
		.addScaledVector(dir, o.wide / (2 * Math.tan(Math.PI / 18) * (o.w / o.h)));
	cam.lookAt(at);
	r.render(s, cam);
	mixer.stopAllAction();
	mixer.uncacheRoot(g.scene);
	return r.domElement.toDataURL("image/png");
};

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

type Flying = "kite" | "crow" | "sparrow" | "gull" | "blacktail";
type Walking = "chicken" | "pigeon";
type Id = Flying | Walking;
type Clip = "fly" | "glide" | "perch" | "walk" | "peck" | "flap";
declare const BIRDS: Record<Id, { ja: string; kb: string; data: string }>;
/** 飛び方：速さ m/s、輪の半径 m、高さ m、[羽ばたく秒の幅]、[滑空の秒の幅]、羽ばたき中と滑空中の上下 m/s。 */
const ways: Record<
	Flying,
	{
		speed: number;
		round: number;
		high: number;
		flap: [number, number];
		rest: [number, number];
		rise: number;
		ease: number;
	}
> = {
	kite: {
		speed: 8,
		round: 9,
		high: 9,
		flap: [1.2, 2.4],
		rest: [7, 14],
		rise: 0.5,
		ease: 0.35,
	},
	crow: {
		speed: 10.5,
		round: 15,
		high: 5.5,
		flap: [5, 9],
		rest: [0.7, 1.6],
		rise: 0.15,
		ease: 0.22,
	},
	sparrow: {
		speed: 9,
		round: 7,
		high: 3.2,
		flap: [0.45, 0.8],
		rest: [0.22, 0.38],
		rise: 1.3,
		ease: 0.06,
	},
	gull: {
		speed: 9.5,
		round: 12,
		high: 5,
		flap: [2, 4],
		rest: [2, 4.5],
		rise: 0.35,
		ease: 0.3,
	},
	blacktail: {
		speed: 9.5,
		round: 13,
		high: 7,
		flap: [2, 4],
		rest: [2, 4.5],
		rise: 0.35,
		ease: 0.3,
	},
};
/** 歩く鳥の過ごし方：歩く秒の幅、曲がる速さ（度/秒）、次にすることの割合 [ついばむ, 立つ, 羽ばたく]。 */
const habits: Record<
	Walking,
	{ walk: [number, number]; turn: number; next: [number, number, number] }
> = {
	chicken: { walk: [2, 5], turn: 80, next: [0.6, 0.28, 0.12] },
	pigeon: { walk: [1.5, 4], turn: 150, next: [0.62, 0.3, 0.08] },
};
const ids = Object.keys(BIRDS) as Id[],
	isWalking = (id: Id): id is Walking => id in habits,
	$ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const r = new THREE.WebGLRenderer({ antialias: true });
r.setPixelRatio(Math.min(devicePixelRatio, 2));
$("#stage").append(r.domElement);
const scene = new THREE.Scene(),
	cam = new THREE.PerspectiveCamera(38, 1, 0.02, 400),
	look = new OrbitControls(cam, r.domElement);
scene.background = new THREE.Color("#a9bccb");
scene.fog = new THREE.Fog("#a9bccb", 40, 160);
scene.add(new THREE.HemisphereLight(0xe8f0f6, 0x8f8c80, 2));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.3);
sun.position.set(6, 12, 8);
scene.add(sun);
const far = new THREE.Group(),
	near = new THREE.Group();
scene.add(far, near);
const plain = (c: string) =>
	new THREE.MeshStandardMaterial({ color: c, roughness: 1 });
const ground = new THREE.Mesh(
	new THREE.CircleGeometry(180, 48),
	plain("#7d8a6c"),
);
ground.rotation.x = -Math.PI / 2;
far.add(ground);
const rail = new THREE.Mesh(
	new THREE.CylinderGeometry(0.03, 0.03, 5, 10),
	plain("#6b6257"),
);
rail.rotation.x = Math.PI / 2;
rail.position.set(0, 1.47, 0);
far.add(rail);
for (const z of [-2.2, 2.2]) {
	const post = new THREE.Mesh(
		new THREE.CylinderGeometry(0.04, 0.05, 1.5, 10),
		plain("#5d554b"),
	);
	post.position.set(0, 0.75, z);
	far.add(post);
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder),
	made = {} as Record<
		Id,
		{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }
	>;
const between = ([a, b]: readonly [number, number]) =>
	a + Math.random() * (b - a);
function bird(id: Id) {
	const body = clone(made[id].scene);
	body.traverse((x) => {
		x.frustumCulled = false;
	});
	const mixer = new THREE.AnimationMixer(body),
		act = Object.fromEntries(
			made[id].animations.map((c) => [c.name, mixer.clipAction(c)]),
		) as Record<Clip, THREE.AnimationAction>;
	return { body, mixer, act };
}
const moving: ((dt: number) => void)[] = [];
function perched(id: Id, at: THREE.Vector3) {
	const b = bird(id);
	b.body.position.copy(at);
	b.act.perch.play();
	b.mixer.update(Math.random() * 5);
	far.add(b.body);
	moving.push((dt) => b.mixer.update(dt));
}
function flying(
	id: Flying,
	centre: [number, number],
	start: number,
	way = 1,
	offset = 0,
) {
	const w = ways[id],
		b = bird(id),
		pace = 0.95 + Math.random() * 0.1,
		round = w.round + offset;
	let angle = start,
		y = w.high + offset * 0.3,
		up = 0,
		flapping = true,
		left = between(w.flap),
		mix = 1;
	b.act.fly.play();
	b.act.glide.play();
	b.act.fly.time = Math.random() * 0.3;
	b.act.fly.timeScale = pace;
	far.add(b.body);
	moving.push((dt) => {
		if ((left -= dt) < 0) {
			flapping = !flapping;
			left = between(flapping ? w.flap : w.rest);
		}
		mix = THREE.MathUtils.clamp(mix + (flapping ? dt : -dt) / w.ease, 0, 1);
		b.act.fly.setEffectiveWeight(mix);
		b.act.glide.setEffectiveWeight(1 - mix);
		// 高さは「羽ばたくと上がり、休むと下がる」。離れすぎたら戻す。
		const wish =
			(flapping ? w.rise : (-w.rise * between(w.flap)) / between(w.flap)) +
			(w.high - y) * 0.25;
		up += (wish - up) * Math.min(1, dt * 4);
		y += up * dt;
		angle += ((way * w.speed) / round) * dt;
		b.body.position.set(
			centre[0] + Math.cos(angle) * round,
			y,
			centre[1] + Math.sin(angle) * round,
		);
		const bank = Math.atan(w.speed ** 2 / (9.8 * round)) * 0.8;
		b.body.rotation.set(
			way * bank,
			-angle - (way * Math.PI) / 2,
			Math.atan2(up, w.speed),
			"YZX",
		);
		b.mixer.update(dt);
	});
}

/** 地面を歩き回る。前へ進む速さは動き walk の重みに合わせるので、足が滑らない。 */
function wandering(id: Walking, centre: [number, number], range: number) {
	const h = habits[id],
		b = bird(id),
		pace = 0.92 + Math.random() * 0.16,
		clipOf = (c: Clip) => made[id].animations.find((a) => a.name === c)!,
		speed = clipOf("walk").userData.speed as number;
	const at = new THREE.Vector2(
			centre[0] + (Math.random() - 0.5) * range,
			centre[1] + (Math.random() - 0.5) * range,
		),
		goal = new THREE.Vector2();
	let heading = Math.random() * 6.28,
		now: Clip = "walk",
		left = 0;
	const weight: Partial<Record<Clip, number>> = {};
	for (const c of ["walk", "peck", "flap", "perch"] as const) {
		weight[c] = c === "walk" ? 1 : 0;
		b.act[c].play();
		b.act[c].setEffectiveWeight(weight[c]!);
	}
	b.act.walk.timeScale = pace;
	b.act.walk.time = Math.random() * 0.4;
	far.add(b.body);
	const go = () => {
		const a = Math.random() * 6.28,
			d = Math.sqrt(Math.random()) * range;
		goal.set(centre[0] + Math.cos(a) * d, centre[1] + Math.sin(a) * d);
		now = "walk";
		left = between(h.walk);
	};
	go();
	moving.push((dt) => {
		const [dx, dz] = [goal.x - at.x, goal.y - at.y];
		if ((left -= dt) < 0 || (now === "walk" && Math.hypot(dx, dz) < 0.15)) {
			if (now !== "walk") go();
			else {
				const p = Math.random();
				now =
					p < h.next[0] ? "peck" : p < h.next[0] + h.next[1] ? "perch" : "flap";
				b.act[now].time = 0;
				left =
					clipOf(now).duration *
						(now === "perch" ? 0.3 + Math.random() * 0.4 : 1) -
					0.2;
			}
		}
		for (const c of Object.keys(weight) as Clip[]) {
			weight[c] = THREE.MathUtils.clamp(
				weight[c]! + (c === now ? dt : -dt) / 0.2,
				0,
				1,
			);
			b.act[c].setEffectiveWeight(weight[c]!);
		}
		const w = weight.walk!,
			off =
				THREE.MathUtils.euclideanModulo(
					Math.atan2(-dz, dx) - heading + Math.PI,
					Math.PI * 2,
				) - Math.PI;
		heading +=
			THREE.MathUtils.clamp(off, -1, 1) *
			THREE.MathUtils.degToRad(h.turn) *
			dt *
			w;
		at.x += Math.cos(heading) * speed * pace * w * dt;
		at.y -= Math.sin(heading) * speed * pace * w * dt;
		b.body.position.set(at.x, 0, at.y);
		b.body.rotation.y = heading;
		b.mixer.update(dt);
	});
}

let shown: ReturnType<typeof bird> | undefined,
	mode = "far",
	clip: Clip = "fly",
	speed = 1;
const span: Record<Id, number> = {
	kite: 1.58,
	crow: 1.02,
	sparrow: 0.225,
	gull: 1.13,
	blacktail: 1.19,
	chicken: 0.69,
	pigeon: 0.66,
};
const clipNames: Record<Clip, string> = {
	fly: "羽ばたく",
	glide: "滑空",
	perch: "止まる",
	walk: "歩く",
	peck: "ついばむ",
	flap: "羽ばたく",
};
function show() {
	far.visible = mode === "far" || mode === "ground";
	near.visible = !far.visible;
	$("#clips").hidden = far.visible;
	for (const x of document.querySelectorAll<HTMLButtonElement>(
		"button[data-mode]",
	))
		x.ariaPressed = String(x.dataset.mode === mode);
	if (!far.visible) {
		const own: Clip[] = isWalking(mode as Id)
			? ["walk", "peck", "flap", "perch"]
			: ["fly", "glide", "perch"];
		if (!own.includes(clip)) clip = own[0]!;
		$("#clips").replaceChildren(
			...own.map((c) => {
				const x = document.createElement("button");
				x.dataset.clip = c;
				x.ariaPressed = String(c === clip);
				x.textContent =
					isWalking(mode as Id) && c === "perch" ? "立つ" : clipNames[c];
				return x;
			}),
		);
	}
	near.clear();
	shown = undefined;
	if (mode === "far") {
		cam.position.set(6.2, 1.8, 4.6);
		look.target.set(0, 3.0, 0);
		look.maxDistance = 60;
		look.minDistance = 1;
		$("#say").textContent =
			"手すりに5種が止まり、上をそれぞれの飛び方で飛んでいます。";
		return;
	}
	if (mode === "ground") {
		cam.position.set(4.6, 1.35, 3.4);
		look.target.set(0.9, 0.15, 0);
		look.maxDistance = 60;
		look.minDistance = 0.5;
		$("#say").textContent =
			"ニワトリとハトが歩き、ついばみ、立ち止まり、ときどきその場で羽ばたきます。";
		return;
	}
	const id = mode as Id,
		w = span[id];
	shown = bird(id);
	near.add(shown.body);
	shown.act[clip].play();
	const middle = isWalking(id)
			? w * (clip === "flap" ? 0.42 : id === "chicken" ? 0.3 : 0.15)
			: clip === "perch"
				? w * (id === "sparrow" ? 0.24 : 0.13)
				: 0,
		away = isWalking(id)
			? clip === "flap"
				? 2.3
				: id === "chicken"
					? 1.5
					: 1.05
			: clip === "perch"
				? 1.35
				: 2.1;
	look.minDistance = w * 0.4;
	look.maxDistance = w * 40;
	look.target.set(0, middle, 0);
	cam.position.set(w * away * 0.62, middle + w * away * 0.3, w * away * 0.72);
	$("#say").textContent =
		`${BIRDS[id].ja}　${BIRDS[id].kb} KB　ホイールで離れると、遠くからの見え方になります。`;
}
const size = () => {
	const { clientWidth: w, clientHeight: h } = $("#stage");
	r.setSize(w, h);
	cam.aspect = w / h;
	cam.updateProjectionMatrix();
};
addEventListener("resize", size);
for (const id of ids) {
	const x = document.createElement("button");
	x.dataset.mode = id;
	x.textContent = BIRDS[id].ja;
	$("#modes").append(x);
}
document.addEventListener("click", (e) => {
	const x = (e.target as HTMLElement).closest?.("button");
	if (!x) return;
	if (x.dataset.mode) {
		mode = x.dataset.mode;
		show();
	}
	if (x.dataset.clip) {
		clip = x.dataset.clip as typeof clip;
		show();
	}
	if (x.dataset.speed) {
		speed = +x.dataset.speed;
		for (const y of document.querySelectorAll<HTMLButtonElement>(
			"button[data-speed]",
		))
			y.ariaPressed = String(y === x);
	}
});
await Promise.all(
	ids.map(async (id) => {
		made[id] = (await loader.parseAsync(
			Uint8Array.from(atob(BIRDS[id].data), (c) => c.charCodeAt(0)).buffer,
			"",
		)) as any;
	}),
);
ids
	.filter((id) => !isWalking(id))
	.forEach((id, i) => perched(id, new THREE.Vector3(0, 1.5, 1.7 - i * 0.85)));
flying("kite", [-10, -9], 0);
flying("kite", [-14, -12], 2.4, -1, 2);
flying("crow", [-13, -11], 1);
flying("crow", [-13, -11], 1.18, 1, 1.4);
flying("gull", [-11, -9], 3);
flying("gull", [-11, -9], 3.4, 1, -1.5);
flying("blacktail", [-13, -10], 4.6, -1);
flying("blacktail", [-13, -10], 4.8, -1, 2);
for (let i = 0; i < 6; i++)
	flying(
		"sparrow",
		[-6, -5],
		2 + i * 0.05 + Math.random() * 0.03,
		1,
		(i % 3) * 0.55,
	);
for (let i = 0; i < 4; i++) wandering("chicken", [1.0, -0.5], 1.5);
for (let i = 0; i < 7; i++) wandering("pigeon", [1.5, 0.9], 1.3);
size();
show();
const step = (dt: number) => {
	if (far.visible) for (const f of moving) f(dt);
	else shown?.mixer.update(dt);
	look.update();
	r.render(scene, cam);
};
(window as any).advance = (seconds: number) => {
	for (let t = 0; t < seconds; t += 1 / 60) step((1 / 60) * speed);
};
let last = performance.now();
r.setAnimationLoop((now: number) => {
	const dt = Math.min(0.05, (now - last) / 1000);
	last = now;
	step(dt * speed);
});
document.body.dataset.ready = "1";

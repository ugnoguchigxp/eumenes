import {
	ACESFilmicToneMapping,
	BoxGeometry,
	BufferGeometry,
	CatmullRomCurve3,
	Color,
	DirectionalLight,
	DoubleSide,
	Float32BufferAttribute,
	Fog,
	HemisphereLight,
	Mesh,
	MeshStandardMaterial,
	PCFShadowMap,
	PerspectiveCamera,
	PlaneGeometry,
	PMREMGenerator,
	Scene,
	SphereGeometry,
	TubeGeometry,
	Vector3,
	WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
	corrosionDefaults,
	corrosionFeatures,
	corrosionPresets,
	corrosionWith,
	type CorrosionFeature,
	type CorrosionFeatures,
	type CorrosionValue,
	type CorrosionValues,
} from "../src/parts/corrosion/kinds";
import { createBarnacles, createCorrosion } from "../src/parts/corrosion/three";
import { hullDepth, hullWidth } from "../src/themes/submarine/parts";

/**
 * Corrosion on a ball, a box, a pipe and a small ship, with a switch for every feature and a slider
 * for every value: the page `bun browser/corrosion-page.ts` writes, and what the
 * browser test draws (docs/avatar-parts.md).
 */
export type PresetName = keyof typeof corrosionPresets;
export type View =
	"all" | "ship" | "box" | "ball" | "pipe" | "close" | "side" | "plate";
export type Asked = {
	features: CorrosionFeatures;
	values: Partial<CorrosionValues>;
	view: View;
	/** Whether the scene is under water: its light and haze. */
	sunken?: boolean;
	/** The same things in three.js's own material, to time corrosion against. */
	plain?: boolean;
	size?: [number, number];
};

/** A ship's hull, `long` by `wide` by `deep`, its deck let in a little under the bulwark. */
function hull(long: number, wide: number, deep: number) {
	const [rings, around] = [90, 28];
	const at: number[] = [];
	const index: number[] = [];
	for (let i = 0; i <= rings; i++) {
		const t = i / rings;
		const rake = 0.07 * Math.max(0, (t - 0.8) / 0.2);
		const sheer = 0.16 * Math.max(0, (t - 0.55) / 0.45) ** 2;
		for (let j = 0; j <= around; j++) {
			const a = (((j / around) * 2 - 1) * Math.PI) / 2;
			const y = 1 - hullDepth(t) * Math.cos(a) ** 0.7;
			at.push(
				(t - 0.5 - rake * (1 - y)) * long,
				(y + sheer * y) * deep,
				hullWidth(t) * Math.sin(a) * wide,
			);
		}
	}
	for (let i = 0; i < rings; i++) {
		const from = i * (around + 1);
		for (let j = 0; j < around; j++) {
			const [a, b] = [from + j, from + j + around + 1];
			index.push(a, b, a + 1, b, b + 1, a + 1);
		}
	}
	for (let j = 1; j < around; j++) index.push(0, j + 1, j);
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(at, 3));
	geometry.setIndex(index);
	geometry.computeVertexNormals();
	return geometry;
}

const canvas = document.createElement("canvas");
document.body.append(canvas);
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
const scene = new Scene();
const camera = new PerspectiveCamera(38, 1, 0.05, 200);
const controls = new OrbitControls(camera, canvas);
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new DirectionalLight(0xfff1dd, 3);
sun.position.set(-5, 9, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, {
	left: -7,
	right: 7,
	top: 7,
	bottom: -7,
	far: 30,
});
const sky = new HemisphereLight(0xbfd4e6, 0x5b5548, 0.5);
scene.add(sun, sky);

const corrosion = createCorrosion({ features: corrosionWith() });
const coated = (colour: number) => {
	const material = new MeshStandardMaterial({
		color: colour,
		metalness: 1,
		roughness: 0.45,
		side: DoubleSide,
	});
	corrosion.apply(material);
	return material;
};
const paints: MeshStandardMaterial[] = [];
const painted = (colour: number) => {
	const material = coated(colour);
	paints.push(material);
	return material;
};
const things = {
	ship: new Mesh(hull(8, 2.4, 2.2), painted(0x5b2f2a)),
	house: new Mesh(new BoxGeometry(1.7, 1.1, 1.2), painted(0x9a978c)),
	ball: new Mesh(new SphereGeometry(0.75, 64, 40), coated(0x4d6470)),
	box: new Mesh(new BoxGeometry(1.3, 1.3, 1.3), painted(0x6d6a3c)),
	pipe: new Mesh(
		new TubeGeometry(
			new CatmullRomCurve3([
				new Vector3(0, 0, 0),
				new Vector3(0, 0.9, 0),
				new Vector3(0.3, 1.4, 0),
				new Vector3(1.2, 1.5, 0),
			]),
			60,
			0.26,
			28,
		),
		coated(0x66737a),
	),
};
const worn = Object.fromEntries(
	Object.entries(things).map(([name, { material }]) => [name, material]),
);
const plain = Object.fromEntries(
	Object.entries(things).map(([name, { material }]) => [
		name,
		new MeshStandardMaterial({
			color: material.color,
			metalness: 1,
			roughness: 0.45,
			side: DoubleSide,
		}),
	]),
);
things.ship.position.set(0, 0, -1.4);
things.ship.rotation.y = 0.12;
things.house.position.set(-1.9, 2.4, -1.6);
things.house.rotation.y = 0.12;
things.ball.position.set(-2.6, 0.75, 1.9);
things.box.position.set(-0.3, 0.65, 2.1);
things.box.rotation.y = 0.5;
things.pipe.position.set(1.7, 0, 2);
const shells = Object.values(things).map((mesh, i) => {
	mesh.castShadow = mesh.receiveShadow = true;
	mesh.customDepthMaterial = corrosion.depth;
	scene.add(mesh);
	mesh.updateWorldMatrix(true, false);
	return createBarnacles(corrosion, mesh, { seed: i + 1 });
});
const floorMaterial = new MeshStandardMaterial({
	color: 0x77736a,
	roughness: 0.95,
});
const floor = new Mesh(
	new PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
	floorMaterial,
);
floor.receiveShadow = true;
scene.add(floor);

const views: Record<View, [eye: Vector3, to: Vector3]> = {
	all: [new Vector3(0.3, 2.6, 9.6), new Vector3(0, 1.05, 0)],
	ship: [new Vector3(4.6, 1.9, 5.2), new Vector3(0.4, 1.1, -1)],
	box: [new Vector3(0.6, 1.5, 4.9), new Vector3(-0.3, 0.65, 2.1)],
	ball: [new Vector3(-2.2, 1.2, 4.6), new Vector3(-2.6, 0.75, 1.9)],
	pipe: [new Vector3(2.2, 1.4, 5), new Vector3(2.1, 0.85, 2)],
	/** The ship's side, over the whole picture. */
	side: [new Vector3(1.2, 1.2, 1.6), new Vector3(1.2, 1.15, -1)],
	/** The ship's plates from arm's length and a little more. */
	plate: [new Vector3(2.5, 1.75, 1.5), new Vector3(2.1, 1.45, -0.3)],
	close: [new Vector3(-2.45, 0.75, 3.2), new Vector3(-2.6, 0.55, 1.9)],
};
function look(view: View) {
	const [eye, to] = views[view];
	camera.position.copy(eye);
	controls.target.copy(to);
	controls.update();
}
function sink(sunken: boolean) {
	const far = new Color(sunken ? 0x123c46 : 0xa9b4ba);
	scene.background = far;
	scene.fog = sunken ? new Fog(far, 3, 22) : new Fog(far, 25, 70);
	sun.color.set(sunken ? 0x9fd6cf : 0xfff1dd);
	sun.intensity = sunken ? 2.2 : 3;
	scene.environmentIntensity = sunken ? 0.35 : 0.8;
	floorMaterial.color.set(sunken ? 0x6b6a58 : 0x77736a);
}
function resize(width: number, height: number, ratio: number) {
	renderer.setPixelRatio(ratio);
	renderer.setSize(width, height);
	camera.aspect = width / height;
	camera.updateProjectionMatrix();
}
function wear(
	features: CorrosionFeatures,
	values: Partial<CorrosionValues>,
	again = true,
) {
	// Only copper goes green: then everything is of bare metal.
	for (const paint of paints) paint.metalness = features.verdigris ? 1 : 0;
	corrosion.turn(features);
	corrosion.set({ ...corrosionDefaults, waterlineHeight: 0.8, ...values });
	if (again) for (const each of shells) each.update();
}
function show(asked: Asked) {
	resize(...(asked.size ?? [1600, 900]), 1);
	sink(asked.sunken ?? false);
	wear(asked.features, asked.values);
	look(asked.view);
	const gl = renderer.getContext();
	while (gl.getError());
	renderer.render(scene, camera);
	return {
		url: canvas.toDataURL("image/png"),
		error: gl.getError(),
		shells: shells.reduce(
			(sum, { mesh }) => sum + (mesh.visible ? mesh.count : 0),
			0,
		),
	};
}

/**
 * Milliseconds a picture of 1920 × 1080 takes the graphics card, for each of `asked`: they take
 * turns, so that whatever else the machine does falls on all alike, and the middle one counts.
 */
function time(asked: Asked[], rounds: number) {
	const gl = renderer.getContext();
	const pixel = new Uint8Array(4);
	const took: number[][] = asked.map(() => []);
	resize(1920, 1080, 1);
	for (let round = -1; round < rounds; round++)
		asked.forEach((each, i) => {
			wear(each.features, each.values);
			look(each.view);
			for (const [name, mesh] of Object.entries(things))
				mesh.material = (each.plain ? plain : worn)[name]!;
			const draw = (times: number) => {
				for (let k = 0; k < times; k++) renderer.render(scene, camera);
				gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			};
			draw(2);
			const from = performance.now();
			draw(6);
			if (round >= 0) took[i]!.push((performance.now() - from) / 6);
		});
	// What else the computer does only ever adds to it: the quicker rounds are nearer the truth.
	return took.map((all) => all.sort((a, b) => a - b)[all.length >> 2]!);
}

/** All of it in flat faces from now on; `bare`: of shapes that come without normals. */
function flatten(bare: boolean) {
	for (const { geometry, material } of Object.values(things)) {
		material.flatShading = true;
		material.needsUpdate = true;
		if (bare) geometry.deleteAttribute("normal");
	}
}

const api = { show, time, flatten };
declare global {
	interface Window {
		corrosion: typeof api;
	}
}
window.corrosion = api;

/** The panel, for a person at the page. */
const featureNames: Record<CorrosionFeature, string> = {
	paintPeeling: "塗装の膨れ・剥離",
	streaks: "錆ダレ",
	corrosionHoles: "貫通穴",
	barnacles: "フジツボ",
	marineSurface: "藻・濡れ・塩",
	waterline: "喫水線",
	verdigris: "緑青（銅・真鍮）",
};
type Slider = [
	name: Exclude<CorrosionValue, "rustColorDeep" | "rustColorBright">,
	label: string,
	low: number,
	high: number,
	of?: CorrosionFeature,
];
const sliders: Slider[] = [
	["weatheringAmount", "全体の劣化度", 0, 1],
	["globalScale", "全体の大きさ", 0.3, 3],
	["rustAmount", "錆の量", 0, 1],
	["rustScale", "錆の大きさ", 0.3, 3],
	["bumpStrength", "凹凸の強さ", 0, 2],
	["peelContrast", "剥がれ際の鋭さ", 0, 1, "paintPeeling"],
	["streakIntensity", "錆ダレの強さ", 0, 1, "streaks"],
	["holeThreshold", "穴の開きにくさ", 0.5, 1, "corrosionHoles"],
	["barnacleAmount", "フジツボの量", 0, 1, "barnacles"],
	["barnacleScale", "フジツボの幅（m）", 0.02, 0.15, "barnacles"],
	["barnacleClusterScale", "群れの幅（m）", 0.2, 2, "barnacles"],
	["barnacleHeight", "フジツボの高さ", 0, 2, "barnacles"],
	["algaeAmount", "藻の量", 0, 1, "marineSurface"],
	["wetness", "濡れ", 0, 1, "marineSurface"],
	["saltCrustAmount", "塩の量", 0, 1, "marineSurface"],
	["waterlineHeight", "喫水線の高さ（m）", 0, 2.5, "waterline"],
	["verdigrisAmount", "緑青の割合", 0, 1, "verdigris"],
];
function panel() {
	const style = document.createElement("style");
	style.textContent = `
body { margin: 0; overflow: hidden; font: 13px/1.5 system-ui, sans-serif; color: #22282b; }
canvas { display: block; }
form { position: fixed; inset: 0 0 0 auto; width: 270px; box-sizing: border-box; padding: 14px; overflow-y: auto; background: #f3f4f2f2; }
fieldset { border: 0; border-top: 1px solid #c9cdca; margin: 0 0 8px; padding: 8px 0 0; }
legend { padding: 0 8px 0 0; font-weight: 600; }
button { font: inherit; margin: 0 4px 4px 0; padding: 3px 8px; border: 1px solid #aab0ad; border-radius: 4px; background: #fff; }
label { display: block; }
label.value { display: grid; grid-template-columns: 1fr auto; margin-top: 4px; }
label.value input { grid-column: 1 / -1; width: 100%; margin: 0; }
label.value[hidden] { display: none; }`;
	document.head.append(style);
	const form = document.createElement("form");
	form.addEventListener("submit", (event) => event.preventDefault());
	const group = (name: string) => {
		const set = document.createElement("fieldset");
		const legend = document.createElement("legend");
		legend.textContent = name;
		set.append(legend);
		form.append(set);
		return set;
	};
	let features = { ...corrosionPresets["Ship Hull (Waterline)"].features };
	let values: Partial<CorrosionValues> = {};
	let sunken = false;
	const refresh: (() => void)[] = [];
	let settling = 0;
	const take = () => {
		wear(features, values, false);
		sink(sunken);
		// The large barnacles find their places once the slider rests.
		clearTimeout(settling);
		settling = window.setTimeout(() => {
			for (const each of shells) each.update();
		}, 120);
		for (const each of refresh) each();
	};
	const button = (set: HTMLElement, name: string, press: () => void) => {
		const made = document.createElement("button");
		made.type = "button";
		made.textContent = name;
		made.addEventListener("click", press);
		set.append(made);
	};
	const presets = group("プリセット");
	const choose = (name: PresetName) => {
		const preset = corrosionPresets[name];
		features = { ...preset.features };
		values = { ...preset.values };
		sunken = name === "Sunken Relic";
		take();
	};
	for (const name of Object.keys(corrosionPresets) as PresetName[])
		button(presets, name, () => choose(name));
	const eyes = group("見る場所");
	for (const [view, name] of [
		["all", "全体"],
		["ship", "船"],
		["ball", "球"],
		["box", "箱"],
		["pipe", "管"],
		["close", "接写"],
	] as const)
		button(eyes, name, () => look(view));
	const switches = group("機能");
	const box = (
		name: string,
		read: () => boolean,
		put: (on: boolean) => void,
	) => {
		const label = document.createElement("label");
		const input = document.createElement("input");
		input.type = "checkbox";
		input.addEventListener("change", () => {
			put(input.checked);
			take();
		});
		refresh.push(() => (input.checked = read()));
		label.append(input, ` ${name}`);
		switches.append(label);
	};
	for (const feature of corrosionFeatures)
		box(
			featureNames[feature],
			() => features[feature],
			(on) => (features[feature] = on),
		);
	box(
		"水中の光",
		() => sunken,
		(on) => (sunken = on),
	);
	const amounts = group("調整");
	for (const [name, text, low, high, of] of sliders) {
		const label = document.createElement("label");
		label.className = "value";
		const input = document.createElement("input");
		const shown = document.createElement("output");
		Object.assign(input, {
			type: "range",
			min: String(low),
			max: String(high),
			step: "any",
		});
		input.addEventListener("input", () => {
			values[name] = Number(input.value);
			take();
		});
		refresh.push(() => {
			input.value = String(corrosion.values[name]);
			shown.textContent = corrosion.values[name].toFixed(2);
			label.hidden = of !== undefined && !features[of];
		});
		label.append(text, shown, input);
		amounts.append(label);
	}
	document.body.append(form);
	const fit = () =>
		resize(innerWidth - 270, innerHeight, Math.min(devicePixelRatio, 2));
	addEventListener("resize", fit);
	fit();
	look("all");
	choose("Ship Hull (Waterline)");
	renderer.setAnimationLoop(() => {
		controls.update();
		renderer.render(scene, camera);
	});
}
if (document.documentElement.dataset.panel) panel();

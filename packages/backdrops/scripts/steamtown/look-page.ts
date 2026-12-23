/**
 * The page ./look.ts takes its pictures of: the props as the files hold them, under a plain light of the
 * town's colours. A face seen from behind is magenta (leaves are seen from both sides by their make).
 */
import {
	BufferGeometry,
	Box3,
	CylinderGeometry,
	DoubleSide,
	Mesh,
	PerspectiveCamera,
	OrthographicCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	MeshBasicMaterial,
	SphereGeometry,
	Vector3,
	WebGLRenderer,
	Color,
	type Camera,
} from "three";
import { readProp, Stuff, type PropShape } from "../../src/parts/megacity/load";

const material = new ShaderMaterial({
	side: DoubleSide,
	vertexShader: `
attribute vec4 aPaint;
attribute vec4 aLook;
varying vec4 vPaint;
varying vec4 vLook;
varying vec3 vFace;
varying vec3 vWorld;
void main() {
	vPaint = aPaint;
	vLook = aLook;
	vFace = normalize(mat3(modelMatrix) * normal);
	vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`,
	fragmentShader: `
varying vec4 vPaint;
varying vec4 vLook;
varying vec3 vFace;
varying vec3 vWorld;
void main() {
	int stuff = int(vLook.x + 0.01);
	if (!gl_FrontFacing && stuff != ${Stuff.leaf}) { gl_FragColor = vec4(1.0, 0.0, 1.0, 1.0); return; }
	// The placer's paint for the door's wood: a muted green.
	vec3 own = vPaint.rgb * mix(vec3(1.0), vec3(0.30, 0.37, 0.32), vPaint.a);
	vec3 n = normalize(vFace);
	vec3 view = normalize(cameraPosition - vWorld);
	vec3 sun = normalize(vec3(0.45, 0.75, 0.55));
	vec3 light = mix(vec3(0.5, 0.45, 0.37), vec3(0.68, 0.76, 0.78), n.y * 0.5 + 0.5)
		+ vec3(0.8, 0.62, 0.42) * max(dot(n, sun), 0.0);
	float open = mix(0.3, 1.0, vLook.y);
	vec3 colour = own * light * open;
	bool shining = stuff == ${Stuff.steel} || stuff == ${Stuff.metal};
	float gloss = stuff == ${Stuff.steel} ? 1.6 : shining ? 0.6 : 0.12;
	float spec = pow(max(dot(reflect(-view, n), sun), 0.0), shining ? 14.0 : 6.0);
	float rim = pow(1.0 - max(dot(view, n), 0.0), 3.0);
	colour += (shining ? own * 2.2 : vec3(0.12)) * (spec * gloss + rim * 0.25) * open;
	gl_FragColor = vec4(colour, 1.0);
}`,
});
const BACK = new Color(0x5f7470);
const renderer = new WebGLRenderer({ antialias: true });
renderer.setClearColor(BACK);

const scenery = (geometry: BufferGeometry, colour: number) =>
	new Mesh(geometry, new MeshBasicMaterial({ color: colour }));

/** A grown person's height, 1.7 m, as a post with a head. */
function person() {
	const body = scenery(new CylinderGeometry(0.11, 0.16, 1.46, 12), 0x2d3836);
	body.position.y = 0.73;
	const head = scenery(new SphereGeometry(0.115, 16, 12), 0x2d3836);
	head.position.y = 1.585;
	return [body, head];
}

function ground(wide: number, deep: number) {
	const floor = scenery(new PlaneGeometry(wide, deep), 0x6a654f);
	floor.rotation.x = -Math.PI / 2;
	floor.position.y = -0.002;
	return floor;
}

const names = [
	"barrel",
	"chest",
	"topiary",
	"trough",
	"bench",
	"cafetable",
	"cafechair",
	"hydrant",
	"postbox",
	"pump",
	"balustrade",
	"entrance",
	"mooring",
];
const walls = ["entrance", "mooring"];

function paper(width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const pen = canvas.getContext("2d")!;
	pen.fillStyle = "#1f2826";
	pen.fillRect(0, 0, width, height);
	return { canvas, pen };
}

function drawn(
	pen: CanvasRenderingContext2D,
	scene: Scene,
	camera: Camera,
	[x, y, w, h]: number[],
	label: string,
) {
	renderer.setSize(w! - 4, h! - 4, false);
	renderer.render(scene, camera);
	pen.drawImage(renderer.domElement, x! + 2, y! + 2);
	pen.font = "18px sans-serif";
	pen.fillStyle = "#f4ead2";
	pen.fillText(label, x! + 10, y! + 24);
}

/** One of them alone, seen by eyes 1.6 m up (far off enough to hold the whole of it). */
function single(
	name: string,
	shape: BufferGeometry,
	aspect: number,
	turn: number,
	close: number,
) {
	const scene = new Scene();
	const mesh = new Mesh(shape, material);
	scene.add(mesh, ground(30, 30));
	const box = new Box3().setFromBufferAttribute(
		shape.getAttribute("position") as never,
	);
	const middle = box.getCenter(new Vector3());
	const size = box.getSize(new Vector3()).length();
	const camera = new PerspectiveCamera(30, aspect, 0.05, 200);
	const away = (size / 2 / Math.tan((15 * Math.PI) / 180)) * close;
	let eye = name === "mooring" ? 5 : 1.6;
	eye = Math.max(eye, middle.y + away * 0.28);
	eye = Math.min(eye, middle.y + away * 0.6);
	const flat = Math.sqrt(Math.max(away ** 2 - (eye - middle.y) ** 2, 0.25));
	camera.position.set(
		middle.x + Math.sin(turn) * flat,
		eye,
		middle.z + Math.cos(turn) * flat,
	);
	camera.lookAt(middle);
	return { scene, camera };
}

/** `only`: one of them large, near by, from `turn`, instead of all the sheets. */
async function all(only?: string, turn = 0.6) {
	const shapes: Record<string, PropShape> = {};
	for (const name of names) {
		const answer = await fetch(`/assets/${name}.glb`);
		shapes[name] = await readProp(name, await answer.arrayBuffer());
	}
	const out: Record<string, string> = {};
	if (only) {
		const { canvas, pen } = paper(1400, 1100);
		const { scene, camera } = single(
			only,
			shapes[only]!.near,
			1396 / 1096,
			turn,
			0.85,
		);
		drawn(pen, scene, camera, [0, 0, 1400, 1100], only);
		out[`close-${only}`] = canvas.toDataURL();
		return out;
	}

	// Each by itself, close.
	for (const [sheet, turn] of [
		["sheet", 0.6],
		["behind", Math.PI + 0.7],
	] as const) {
		const { canvas, pen } = paper(2000, 1600);
		for (const [i, name] of names.entries()) {
			const at = [(i % 4) * 500, Math.floor(i / 4) * 400, 500, 400];
			const angle = name === "mooring" ? turn + 0.5 : turn;
			if (sheet === "behind" && walls.includes(name)) continue;
			const { scene, camera } = single(
				name,
				shapes[name]!.near,
				496 / 396,
				angle,
				1.0,
			);
			drawn(pen, scene, camera, at, name);
		}
		out[sheet] = canvas.toDataURL();
	}

	// Near by, some way off and from afar: at the size each is seen in the street.
	for (const [part, list] of [
		["lods-1", names.slice(0, 7)],
		["lods-2", names.slice(7)],
	] as const) {
		const { canvas, pen } = paper(1500, list.length * 300);
		for (const [row, name] of list.entries())
			for (const [k, distance] of (["near", "mid", "far"] as const).entries()) {
				const { scene, camera } = single(
					name,
					shapes[name]![distance],
					496 / 296,
					name === "mooring" ? 1.1 : 0.6,
					[1, 1, 1][k]!,
				);
				drawn(
					pen,
					scene,
					camera,
					[k * 500, row * 300, 500, 300],
					`${name} ${distance}`,
				);
			}
		out[part] = canvas.toDataURL();
	}

	// All to one scale, beside a person.
	const { canvas, pen } = paper(2200, 1100);
	const rows = [
		["barrel", "chest", "topiary", "trough", "bench", "cafetable", "cafechair"],
		["hydrant", "postbox", "pump", "balustrade", "entrance"],
	];
	for (const [row, list] of rows.entries()) {
		const scene = new Scene();
		scene.add(ground(60, 6));
		let x = 0;
		for (const piece of person()) {
			piece.position.x = x;
			scene.add(piece);
		}
		x += 0.45;
		for (const name of list) {
			const shape = shapes[name]!.near;
			const box = new Box3().setFromBufferAttribute(
				shape.getAttribute("position") as never,
			);
			const mesh = new Mesh(shape, material);
			mesh.position.x = x - box.min.x;
			mesh.rotation.y = 0;
			x += box.max.x - box.min.x + 0.25;
			scene.add(mesh);
		}
		const wide = 10.6;
		const high = (wide * 546) / 2196;
		const camera = new OrthographicCamera(
			-wide / 2,
			wide / 2,
			high / 2,
			-high / 2,
			0.1,
			100,
		);
		const from = new Vector3(0, 2.2, 10);
		const look = new Vector3((x - 0.3) / 2, 1.16, 0);
		camera.position.copy(look).add(from);
		camera.lookAt(look);
		drawn(
			pen,
			scene,
			camera,
			[0, row * 550, 2200, 550],
			row ? "" : "person = 1.7 m",
		);
	}
	out.lineup = canvas.toDataURL();
	return out;
}

Object.assign(window, { pictures: all });

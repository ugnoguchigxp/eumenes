import {
	BoxGeometry,
	Group,
	Mesh,
	MeshBasicMaterial,
	PerspectiveCamera,
	PlaneGeometry,
	ShaderMaterial,
	type Scene,
} from "three";
import { labCamera, type LabFrame } from "@eumenes/backdrops/themes/ai-lab";

/** Keep studio lights in the model's local space. Move the fixed camera and depth
 * silhouettes together, exactly opposite the maid's displacement on the floor. */
export function createLabStage(scene: Scene) {
	const camera = new PerspectiveCamera();
	const room = new Group();
	room.renderOrder = -2;
	const unit = new BoxGeometry();
	const matte = new MeshBasicMaterial({ colorWrite: false });
	function box(
		x: number,
		y: number,
		h: number,
		w: number,
		d: number,
		height: number,
		yaw = 0,
	) {
		const object = new Mesh(unit, matte);
		object.scale.set(w, height, d);
		object.position.set(x, h, -y);
		object.rotation.y = (yaw * Math.PI) / 180;
		room.add(object);
	}
	// The depth-only proxies use the same measurements as the Blender workstations.
	box(8.2, 6.2, 0.915, 1.7, 0.8, 0.05);
	for (const x of [7.48, 8.92]) {
		box(x, 6.2, 0.455, 0.083, 0.08, 0.86);
		box(x, 6.2, 0.02, 0.1, 0.66, 0.04);
		box(x, 6.2, 0.87, 0.1, 0.52, 0.04);
	}
	box(8.2, 6.2, 0.865, 1.44, 0.04, 0.05);
	box(8.2, 6.44, 0.84, 0.8, 0.08, 0.08);
	box(3, 2.55, 0.705, 2.8, 0.9, 0.05);
	box(3.215, 2.65544, 0.905, 0.67, 0.03, 0.3, 18.5);
	box(3.87877, 2.65749, 0.905, 0.67, 0.03, 0.3, -18);
	const shade = new Mesh(
		new PlaneGeometry(0.76, 0.48),
		new ShaderMaterial({
			vertexShader:
				"varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
			fragmentShader:
				"varying vec2 vUv; void main(){float d=length(vUv-.5);gl_FragColor=vec4(.075,.037,.08,.53*(1.-smoothstep(.035,.50,d)));}",
			transparent: true,
			depthWrite: false,
		}),
	);
	shade.rotation.x = -Math.PI / 2;
	shade.position.z = 0.034;
	scene.add(room, shade);
	return {
		place(frame?: LabFrame) {
			room.visible = shade.visible = !!frame;
			if (!frame) return;
			const { pose, view } = frame;
			room.position.set(-pose.x, 0, pose.y);
			camera.position.set(
				labCamera.x - pose.x,
				labCamera.height,
				pose.y - labCamera.y,
			);
			camera.quaternion.copy(view.quaternion);
			camera.near = view.near;
			camera.far = view.far;
			camera.projectionMatrix.copy(view.projectionMatrix);
			camera.projectionMatrixInverse.copy(view.projectionMatrixInverse);
			return camera;
		},
		dispose() {
			scene.remove(room, shade);
			unit.dispose();
			matte.dispose();
			shade.geometry.dispose();
			shade.material.dispose();
		},
	};
}

import { type IUniform, type Mesh, type ShaderMaterial, Vector2 } from "three";

type Maker<Shape> = { build(shape: Shape): Mesh; dispose(): void };

/**
 * Makes meshes whose marks are read by their place in the land (`uBase`: where the scene's middle is), as
 * ../../parts/works and ../../parts/crags do. The train's scene slides by without end and such a place would grow
 * too large to tell a mark from the next, so each mesh has one of its own that goes on being the same.
 */
export function createPinned<Shape>(
	shared: Record<string, IUniform>,
	maker: (uniforms: Record<string, IUniform>) => Maker<Shape>,
) {
	const base = { value: new Vector2() };
	const { build, dispose } = maker({ ...shared, uBase: base });
	return {
		/** `at`: how far along the line the shape is counted from. */
		build(shape: Shape, at: number) {
			const mesh = build(shape);
			mesh.onBeforeRender = (
				_renderer,
				_scene,
				_camera,
				_geometry,
				material,
			) => {
				base.value.set((at % 1e4) - mesh.position.x, 0);
				(material as ShaderMaterial).uniformsNeedUpdate = true;
			};
			return mesh;
		},
		dispose,
	};
}

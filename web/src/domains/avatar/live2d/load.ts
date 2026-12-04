import { preload } from "react-dom";
import type { HiyoriMotionReferences } from "./motion";

export const cubismCoreUrl = "/live2d/live2dcubismcore.min.js";
export const cubismShaderHome = "/live2d/shaders/";
export const hiyoriModelHome = "/live2d/hiyori/";
export const hiyoriModelUrl = hiyoriModelHome + "Hiyori.model3.json";

let loading: Promise<void> | undefined;
/** The official Core is a classic script. One copy serves successive mounts. */
export function loadCubismCore(): Promise<void> {
	return (loading ??= new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = cubismCoreUrl;
		script.onload = () => resolve();
		script.onerror = () => {
			script.remove();
			loading = undefined;
			reject(new Error("avatar_core_unavailable"));
		};
		document.head.append(script);
	}));
}

export async function loadCubismSdk(signal: AbortSignal) {
	await loadCubismCore();
	signal.throwIfAborted();
	return import("../../../../../vendor/live2d/framework.js");
}

/** The SDK fetches these same files when the first frame is drawn. */
export async function preloadCubismShaders(signal: AbortSignal) {
	const { default: assets } =
		await import("../../../../../vendor/live2d/assets.json");
	signal.throwIfAborted();
	const publicRoot = "web/public";
	for (const path of Object.keys(assets.sha256)) {
		if (path.startsWith(publicRoot + cubismShaderHome))
			preload(path.slice(publicRoot.length), {
				as: "fetch",
				crossOrigin: "anonymous",
			});
	}
}

async function bytes(path: string, signal: AbortSignal) {
	const response = await fetch(hiyoriModelHome + path, { signal });
	if (!response.ok) throw new Error("avatar_asset_unavailable");
	return response.arrayBuffer();
}

export async function loadHiyoriFiles(signal: AbortSignal) {
	const response = await fetch(hiyoriModelUrl, { signal });
	if (!response.ok) throw new Error("avatar_asset_unavailable");
	const setting = (await response.json()) as {
		FileReferences: {
			Moc: string;
			Textures: string[];
			Physics: string;
			Pose: string;
			Motions?: HiyoriMotionReferences;
		};
	};
	const files = setting.FileReferences;
	const [mocBytes, physicsBytes, poseBytes, ...textureBytes] =
		await Promise.all([
			bytes(files.Moc, signal),
			bytes(files.Physics, signal),
			bytes(files.Pose, signal),
			...files.Textures.map((path) => bytes(path, signal)),
		]);
	return {
		mocBytes,
		physicsBytes,
		poseBytes,
		textureBytes,
		motions: files.Motions,
	};
}

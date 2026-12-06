import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../../../client/transport";
import type { GlbScene } from "../../components/domains/glb-scene";
import { GlbTooLargeError, type Parametric3dApi } from "./api";
import "./Parametric3dViewer.css";

type Loaded = { key: string; error?: string };

function failure(cause: unknown) {
	if (cause instanceof GlbTooLargeError)
		return "ファイルが大きすぎるため表示できません（64 MiB まで）。";
	if (cause instanceof ApiError && cause.status === 404)
		return "3Dモデルが見つかりません。";
	return "3Dモデルを読み込めませんでした。";
}

/**
 * Shows one GLB read through the authenticated API (never a URL with a credential),
 * reusing the model3d domain's three.js scene. GPU resources are released on change.
 */
export function Parametric3dViewer({
	targetKind,
	targetId,
	api,
}: {
	targetKind: "works" | "projects";
	targetId: string;
	api: Parametric3dApi;
}) {
	const frame = useRef<HTMLDivElement>(null);
	const scene = useRef<GlbScene | null>(null);
	const [dark, setDark] = useState(false);
	const [loaded, setLoaded] = useState<Loaded>();
	const key = `${targetKind}:${targetId}`;
	useEffect(() => {
		const abort = new AbortController();
		let disposed = false;
		let created: GlbScene | undefined;
		void (async () => {
			try {
				const [{ createGlbScene }, bytes] = await Promise.all([
					import("../../components/domains/glb-scene"),
					api.content(targetKind, targetId, abort.signal),
				]);
				if (disposed || !frame.current) return;
				created = createGlbScene(frame.current, dark ? "dark" : "light");
				scene.current = created;
				await created.show(bytes);
				if (!disposed) setLoaded({ key });
			} catch (cause) {
				if (!disposed) setLoaded({ key, error: failure(cause) });
			}
		})();
		return () => {
			disposed = true;
			abort.abort();
			created?.dispose();
			scene.current = null;
		};
		// The background only recolours the live scene; it must not reload the model.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [key, api]);
	const current = loaded?.key === key ? loaded : undefined;
	return (
		<section
			className="model3d-viewer-host"
			aria-label="3Dモデルの表示"
			data-background={dark ? "dark" : "light"}
		>
			<div ref={frame} className="model3d-viewer-frame" />
			{!current && (
				<output className="model3d-viewer-status">読み込んでいます</output>
			)}
			{current?.error && (
				<p className="model3d-viewer-status" role="alert">
					{current.error}
				</p>
			)}
			<div className="model3d-viewer-tools">
				<small>ドラッグで回転、ホイールやピンチで拡大・縮小</small>
				<button type="button" onClick={() => scene.current?.reset()}>
					視点をリセット
				</button>
				<button
					type="button"
					aria-pressed={dark}
					onClick={() => {
						const next = !dark;
						setDark(next);
						scene.current?.setBackground(next ? "dark" : "light");
					}}
				>
					背景を{dark ? "明るく" : "暗く"}する
				</button>
			</div>
		</section>
	);
}

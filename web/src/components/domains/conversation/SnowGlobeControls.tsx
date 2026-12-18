import { useCallback, useEffect, useRef, useState } from "react";
import {
	readSnowGlobeView,
	saveSnowGlobeView,
	snowGlobeSeasons,
	type SnowGlobeView,
} from "../../../domains/avatar";

/** The right-hand panel can close without resetting the chosen season or camera. */
export function useSnowGlobeView() {
	const [globe, setGlobe] = useState(readSnowGlobeView);
	const saved = useRef(globe);
	useEffect(() => {
		if (saved.current === globe) return;
		saveSnowGlobeView(globe);
		saved.current = globe;
	}, [globe]);
	const changeGlobe = useCallback((patch: Partial<SnowGlobeView>) => {
		setGlobe((current) => ({ ...current, ...patch }));
	}, []);
	return { globe, changeGlobe };
}

export function SnowGlobeControls({
	view,
	onChange,
}: {
	view: SnowGlobeView;
	onChange(patch: Partial<SnowGlobeView>): void;
}) {
	const root = useRef<HTMLDetailsElement>(null);
	useEffect(() => {
		const close = (event: PointerEvent) => {
			const panel = root.current;
			if (panel?.open && !panel.contains(event.target as Node))
				panel.open = false;
		};
		const escape = (event: KeyboardEvent) => {
			const panel = root.current;
			if (event.key !== "Escape" || !panel?.open) return;
			const focused = panel.contains(document.activeElement);
			panel.open = false;
			if (focused) panel.querySelector("summary")?.focus();
		};
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", escape);
		};
	}, []);
	return (
		<>
			{!view.outside && (
				<button
					className="snow-globe-pull-back"
					type="button"
					onClick={() => onChange({ outside: true })}
				>
					<svg
						width="16"
						height="16"
						viewBox="0 0 16 16"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
						aria-hidden="true"
					>
						<path d="m3 5 5 5 5-5" />
					</svg>
					視点を引く
				</button>
			)}
			<details className="snow-globe-controls" ref={root}>
				<summary aria-label="スノードームの操作" title="スノードームの操作">
					<svg
						width="24"
						height="24"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						aria-hidden="true"
					>
						<path d="M7 17a8 8 0 1 1 10 0H7Zm0 0-2 4h14l-2-4M12 6v8m-3.5-6 7 4m0-4-7 4" />
					</svg>
				</summary>
				<fieldset aria-label="スノードームの設定">
					{snowGlobeSeasons.map((label, season) => (
						<button
							key={label}
							type="button"
							aria-pressed={season === view.season}
							onClick={() => onChange({ season })}
						>
							{label}
						</button>
					))}
					<div className="snow-globe-actions">
						{view.outside && (
							<button
								type="button"
								onClick={() => onChange({ outside: false })}
							>
								街へ戻る
							</button>
						)}
						<button
							type="button"
							onClick={() => onChange({ shakes: view.shakes + 1 })}
						>
							揺らす
						</button>
						<button
							className="snow-globe-play"
							type="button"
							onClick={() => onChange({ paused: !view.paused })}
						>
							{view.paused ? "再生" : "一時停止"}
						</button>
					</div>
				</fieldset>
			</details>
		</>
	);
}

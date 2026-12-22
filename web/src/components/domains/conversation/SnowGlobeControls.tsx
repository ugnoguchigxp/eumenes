import { useCallback, useEffect, useRef, useState } from "react";
import {
	readSnowGlobeView,
	saveSnowGlobeView,
	snowGlobeSeasons,
	type SnowGlobeView,
} from "../../../domains/avatar";

/** The menu can close without resetting the chosen season or camera. */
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

type SnowGlobeProps = {
	view: SnowGlobeView;
	onChange(patch: Partial<SnowGlobeView>): void;
};

/** On the scene itself, beside the lower edge that does the same when pressed. */
export function SnowGlobePullBack({ view, onChange }: SnowGlobeProps) {
	if (view.outside) return null;
	return (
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
	);
}

/** The snow globe's own section of the theme menu. */
export function SnowGlobeControls({ view, onChange }: SnowGlobeProps) {
	return (
		<fieldset className="avatar-view-section">
			<legend>スノードームの設定</legend>
			<div className="avatar-view-actions avatar-shaders">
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
			</div>
			<div className="avatar-view-actions avatar-shaders">
				{view.outside && (
					<button type="button" onClick={() => onChange({ outside: false })}>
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
	);
}

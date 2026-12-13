import type { Report } from "./view";
const metric = (x: number) =>
	Number(x.toFixed(3)).toLocaleString("ja-JP", { maximumFractionDigits: 3 });
export function Measurements({
	report,
	hidden,
	toggle,
}: {
	report: Report;
	hidden: string[];
	toggle: (name: string) => void;
}) {
	const parts = Object.entries(report.parts);
	if (!parts.length) return <section>部品のない作品です。</section>;
	const size = ([0, 1, 2] as const).map(
		(i) =>
			Math.max(...parts.map(([, p]) => p.bbox_max[i])) -
			Math.min(...parts.map(([, p]) => p.bbox_min[i])),
	);
	return (
		<section>
			<h4>実測 · {parts.length} 部品</h4>
			<p>
				外形 {size.map(metric).join(" × ")} mm
				<br />
				総体積 {metric(parts.reduce((s, [, p]) => s + p.volume, 0))} mm³
			</p>
			{report.isolated?.length ? (
				<p className="wb-fail">孤立 · {report.isolated.join("、")}</p>
			) : null}
			{report.contacts.map((c) => (
				<p
					key={c.a + "|" + c.b}
					className={c.kind === "FlushContact" ? "wb-pass" : "wb-fail"}
				>
					{c.a} ↔ {c.b}{" "}
					{c.kind === "FlushContact"
						? "面接触"
						: c.kind === "Intersecting"
							? "干渉"
							: c.kind === "NearGap"
								? "隙間"
								: c.kind}
				</p>
			))}
			{report.findings?.map((w, i) => (
				<p key={i}>
					{w.code} · {w.message}
				</p>
			))}
			{report.warnings?.map((w, i) => (
				<p key={i}>{w}</p>
			))}
			<details>
				<summary>部品の表示と実測</summary>
				{parts.map(([name, p]) => (
					<div key={name} className="wb-part">
						<label>
							<input
								type="checkbox"
								aria-label={`${name}を表示`}
								checked={!hidden.includes(name)}
								onChange={() => toggle(name)}
							/>
							{name}
						</label>
						<div>{p.size.map(metric).join(" × ")} mm</div>
						<small>
							範囲 {p.bbox_min.map(metric).join(" / ")} 〜{" "}
							{p.bbox_max.map(metric).join(" / ")} mm
							<br />
							体積 {metric(p.volume)} mm³ ·{" "}
							{p.watertight === undefined
								? "水密性未取得"
								: p.watertight
									? "水密"
									: "非水密"}
							<br />
							表面積{" "}
							{p.surface_area === undefined
								? "未取得"
								: `${metric(p.surface_area)} mm²`}{" "}
							· 三角形 {p.tris ?? "未取得"}
						</small>
					</div>
				))}
			</details>
		</section>
	);
}

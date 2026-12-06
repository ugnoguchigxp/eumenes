import { Button, RadioButtonGroup } from "@eumenes/design-system";
import { type DecisionLevel, LEVELS } from "./decision";
import type { DuelSide } from "./match";

/** Games a side must win to take the match. */
export const MATCH_WINS = 2;

/** Icons for stones coming: big rocks of 30, rows of 6, single stones (at most six icons). */
function stoneIcons(n: number) {
	const out: ("rock" | "row" | "one")[] = [];
	let left = n;
	for (const [size, kind] of [
		[30, "rock"],
		[6, "row"],
		[1, "one"],
	] as const)
		while (left >= size && out.length < 6) {
			out.push(kind);
			left -= size;
		}
	return out;
}

/** One side: its name and wins, the stones coming to it, its score, its next pairs and its tank. */
export function DuelPanel({
	side,
	name,
	wins,
	incoming,
	score,
	nextRef,
	boardRef,
}: {
	side: DuelSide;
	name: string;
	wins: number;
	incoming: number;
	score: number;
	nextRef: (canvas: HTMLCanvasElement | null) => void;
	boardRef: (canvas: HTMLCanvasElement | null) => void;
}) {
	return (
		<section className="drop-duel-side" data-side={side}>
			<div className="drop-duel-who">
				<span className="drop-duel-name">{name}</span>
				<span className="drop-duel-wins" aria-label={`${wins}勝`}>
					{Array.from({ length: MATCH_WINS }, (_, k) => (
						<i key={k} data-on={wins > k || undefined} />
					))}
				</span>
			</div>
			{side === "agent" && <p className="drop-duel-driver">決定モデルが操作</p>}
			<div className="drop-duel-row">
				<div>
					<div className="drop-duel-tray" aria-label={`届く石 ${incoming}個`}>
						{stoneIcons(incoming).map((kind, k) => (
							<i key={`${kind}${k}`} data-kind={kind} />
						))}
						{incoming > 0 && <span>{incoming}</span>}
					</div>
					<p className="drop-duel-score">
						得点 <b>{score.toLocaleString()}</b>
					</p>
				</div>
				<canvas ref={nextRef} aria-label={`${name}の次の組`} />
			</div>
			<div className="drop-duel-tank">
				<canvas ref={boardRef} aria-label={`${name}の盤`} />
			</div>
		</section>
	);
}

/** The card over the tanks while the game does not run: the start menu, the pause, a game's result. */
export function DuelCard({
	view,
	agent,
	level,
	onLevel,
	wins,
	winner,
	onStart,
	onResume,
	onMenu,
	onTitle,
}: {
	view: "menu" | "pause" | "result";
	agent: string;
	level: DecisionLevel;
	onLevel: (level: DecisionLevel) => void;
	wins: { user: number; agent: number };
	winner: DuelSide | "draw" | null;
	/** Start a game; `fresh` begins a new match. */
	onStart: (fresh: boolean) => void;
	onResume: () => void;
	onMenu: () => void;
	onTitle: () => void;
}) {
	const matchOver = wins.user >= MATCH_WINS || wins.agent >= MATCH_WINS;
	const resultText =
		winner === "draw"
			? "引き分け"
			: winner === "user"
				? matchOver
					? "あなたがマッチに勝ちました"
					: "あなたの勝ち"
				: matchOver
					? `${agent}がマッチに勝ちました`
					: `${agent}の勝ち`;
	return (
		<div className="drop-duel-overlay">
			<div className="drop-duel-card">
				{view === "menu" && (
					<>
						<h3>{agent}とぷにぷにドロップで対戦</h3>
						<ul>
							<li>
								同じ色を4つ以上つなげると消えます。消えたあとに落ちて、また消えると連鎖です。
							</li>
							<li>
								連鎖が長いほど灰色の石を相手へ送ります。届く前に自分の連鎖で相殺できます。
							</li>
							<li>×の位置まで積み上がった側の負けです。</li>
							<li>{`${agent}の側は決定モデルが操作し、${agent}は局面ごとに話します。`}</li>
						</ul>
						<RadioButtonGroup
							label="決定モデルの強さ"
							options={(["easy", "normal", "hard"] as const).map((value) => ({
								value,
								label: LEVELS[value].label,
							}))}
							value={level}
							onValueChange={(v) => onLevel(v as DecisionLevel)}
						/>
						<div className="drop-duel-buttons">
							<Button type="button" onClick={() => onStart(true)}>
								対戦を始める
							</Button>
							<Button type="button" variant="outline" onClick={onTitle}>
								タイトルを見る
							</Button>
						</div>
					</>
				)}
				{view === "pause" && (
					<>
						<h3>一時停止中</h3>
						<p>画面から操作が離れたため止めました。</p>
						<div className="drop-duel-buttons">
							<Button type="button" onClick={onResume}>
								再開する
							</Button>
							<Button type="button" variant="outline" onClick={onMenu}>
								やめる
							</Button>
						</div>
					</>
				)}
				{view === "result" && (
					<>
						<h3>{resultText}</h3>
						<p>{`あなた ${wins.user} − ${wins.agent} ${agent}（${MATCH_WINS}本先取）`}</p>
						<div className="drop-duel-buttons">
							<Button type="button" onClick={() => onStart(matchOver)}>
								{matchOver ? "新しいマッチ" : "次の試合"}
							</Button>
							<Button type="button" variant="outline" onClick={onMenu}>
								強さを変える
							</Button>
						</div>
					</>
				)}
			</div>
		</div>
	);
}

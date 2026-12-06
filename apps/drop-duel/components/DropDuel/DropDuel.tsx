/* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions --
   The game area takes focus and its keys only while focused, so typing elsewhere never moves a drop. */
import { Button, cn } from "@eumenes/design-system";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { type DecisionLevel, LEVELS } from "./decision";
import { boardSize, drawBoard, drawNext } from "./draw";
import { W } from "./engine";
import { useDuelSound } from "./duelSound";
import {
	createMatch,
	type DuelAction,
	type DuelMoment,
	type DuelSide,
	type Match,
} from "./match";
import { DuelCard, DuelPanel, MATCH_WINS } from "./panels";
import { TitleAnimation } from "./TitleAnimation";

import "./DropDuel.css";

export type DropDuelLevel = DecisionLevel;
export type DropDuelWins = { user: number; agent: number };
/** A moment of the match the screen reports (the conversation says something about it). */
export type DropDuelPhase =
	| { kind: "start"; game: number; level: DropDuelLevel; wins: DropDuelWins }
	| (DuelMoment & { game: number })
	| {
			kind: "end";
			game: number;
			winner: DuelSide | "draw";
			wins: DropDuelWins;
			/** A side reached `MATCH_WINS`. */
			matchOver: boolean;
			score: DropDuelWins;
			maxChain: DropDuelWins;
			seconds: number;
	  };

export type DropDuelProps = {
	title?: string;
	/** Display name of the agent whose side the decision model plays (default: "Eumenes"). */
	agentName?: string;
	/** A line from the host (e.g. why the conversation was not told). */
	message?: string;
	onPhase?: (phase: DropDuelPhase) => void;
	className?: string;
};

const DEFAULT_AGENT_NAME = "Eumenes";
type View = "title" | "menu" | "play" | "pause" | "result";

const KEYS: Record<string, DuelAction> = {
	ArrowLeft: "left",
	KeyA: "left",
	ArrowRight: "right",
	KeyD: "right",
	ArrowDown: "down",
	KeyS: "down",
	ArrowUp: "drop",
	KeyW: "drop",
	Space: "drop",
	KeyZ: "ccw",
	KeyQ: "ccw",
	KeyK: "ccw",
	Comma: "ccw",
	KeyX: "cw",
	KeyE: "cw",
	KeyL: "cw",
	Period: "cw",
};
const PAD: { action: DuelAction; label: string; text: string }[] = [
	{ action: "left", label: "左へ", text: "◀" },
	{ action: "right", label: "右へ", text: "▶" },
	{ action: "ccw", label: "左回転", text: "↺" },
	{ action: "cw", label: "右回転", text: "↻" },
	{ action: "down", label: "速く落とす", text: "▼" },
	{ action: "drop", label: "一気に落とす", text: "⤓" },
];

type Hud = { score: [number, number]; incoming: [number, number] };
const hudKey = (h: Hud) => `${h.score.join()}|${h.incoming.join()}`;

/** Space between the two tanks, in cells. */
const GAP_CELLS = 2;

function useCellSize(ref: React.RefObject<HTMLDivElement | null>) {
	const [cs, setCs] = useState(24);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		// The arena is two tanks of W cells, their borders (16px) and a gap of
		// GAP_CELLS cells; the root's side padding (32px) is inside clientWidth.
		const measure = () => {
			const width = el.clientWidth - 32 - 16;
			setCs(
				Math.max(14, Math.min(32, Math.floor(width / (W * 2 + GAP_CELLS)))),
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, [ref]);
	return cs;
}

function sizeCanvas(canvas: HTMLCanvasElement | null, w: number, h: number) {
	if (!canvas) return;
	const dpr = Math.min(2, window.devicePixelRatio || 1);
	canvas.width = Math.round(w * dpr);
	canvas.height = Math.round(h * dpr);
	canvas.style.width = `${w}px`;
	canvas.style.height = `${h}px`;
	canvas.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function DropDuel({
	title,
	agentName,
	message,
	onPhase,
	className,
}: DropDuelProps) {
	const agent = agentName?.trim() || DEFAULT_AGENT_NAME;
	const rootRef = useRef<HTMLDivElement>(null);
	// Each side's tank and next-pair canvases, by side (user 0, agent 1).
	const canvases = useRef({
		boards: [null, null] as (HTMLCanvasElement | null)[],
		nexts: [null, null] as (HTMLCanvasElement | null)[],
	});
	const cs = useCellSize(rootRef);
	const matchRef = useRef<Match | null>(null);
	const duelSound = useDuelSound();
	const [view, setView] = useState<View>("title");
	const viewRef = useRef<View>("title");
	const [level, setLevel] = useState<DropDuelLevel>("normal");
	const [wins, setWins] = useState<DropDuelWins>({ user: 0, agent: 0 });
	const [game, setGame] = useState(0);
	const [hud, setHud] = useState<Hud>({ score: [0, 0], incoming: [0, 0] });
	const [winner, setWinner] = useState<DuelSide | "draw" | null>(null);
	const phaseRef = useRef(onPhase);
	const stateRef = useRef({ wins, game, level });
	useLayoutEffect(() => {
		phaseRef.current = onPhase;
		stateRef.current = { wins, game, level };
	});

	const show = useCallback((next: View) => {
		viewRef.current = next;
		setView(next);
	}, []);

	const start = useCallback(
		(fresh: boolean) => {
			const s = stateRef.current;
			const nextWins = fresh ? { user: 0, agent: 0 } : s.wins;
			const nextGame = fresh ? 1 : s.game + 1;
			setWins(nextWins);
			setGame(nextGame);
			setWinner(null);
			const sound = duelSound();
			sound.unlock();
			matchRef.current = createMatch({
				seed: Date.now() & 0x7fffffff,
				level: LEVELS[s.level],
				onMoment: (m) => phaseRef.current?.({ ...m, game: nextGame }),
				onLand: (side) => sound.land(side),
				onClear: (side, chain) => sound.chain(side, chain),
			});
			show("play");
			rootRef.current?.focus();
			phaseRef.current?.({
				kind: "start",
				game: nextGame,
				level: s.level,
				wins: nextWins,
			});
		},
		[show, duelSound],
	);

	const finish = useCallback(
		(match: Match, result: DuelSide | "draw") => {
			const s = stateRef.current;
			const nextWins = {
				user: s.wins.user + (result === "user" ? 1 : 0),
				agent: s.wins.agent + (result === "agent" ? 1 : 0),
			};
			setWins(nextWins);
			setWinner(result);
			show("result");
			const [u, a] = match.players;
			phaseRef.current?.({
				kind: "end",
				game: s.game,
				winner: result,
				wins: nextWins,
				matchOver: nextWins.user >= MATCH_WINS || nextWins.agent >= MATCH_WINS,
				score: { user: u.score, agent: a.score },
				maxChain: { user: u.maxChain, agent: a.maxChain },
				seconds: Math.round(match.elapsed / 1000),
			});
		},
		[show],
	);

	const pause = useCallback(() => {
		matchRef.current?.releaseAll();
		if (viewRef.current === "play") show("pause");
	}, [show]);

	const showArena = view !== "title";

	useLayoutEffect(() => {
		if (!showArena) return;
		const { width, height } = boardSize(cs);
		const m = Math.round(cs * 0.55);
		const { boards, nexts } = canvases.current;
		for (const i of [0, 1]) {
			sizeCanvas(boards[i] ?? null, width, height);
			sizeCanvas(nexts[i] ?? null, m * 2 + Math.round(m * 0.7), m * 2);
		}
	}, [cs, showArena]);

	useEffect(() => {
		let frame = 0;
		let last = performance.now();
		let lastHud = "";
		const tick = (now: number) => {
			const dt = Math.min(50, now - last);
			last = now;
			const match = matchRef.current;
			if (match) {
				if (viewRef.current === "play") {
					match.step(dt);
					const result = match.result();
					if (result) finish(match, result);
				}
				if (viewRef.current !== "pause") match.age(dt);
				const result = match.result();
				match.players.forEach((p, i) => {
					const c = canvases.current.boards[i]?.getContext("2d");
					if (c) drawBoard(c, p, cs, p.state === "dead" && result !== null);
					const n = canvases.current.nexts[i]?.getContext("2d");
					if (n)
						drawNext(
							n,
							[match.pairs.at(p.drawn), match.pairs.at(p.drawn + 1)],
							Math.round(cs * 0.55),
						);
				});
				const [u, a] = match.players;
				const next: Hud = {
					score: [u.score, a.score],
					incoming: [u.pending + a.outgoing, a.pending + u.outgoing],
				};
				const key = hudKey(next);
				if (key !== lastHud) {
					lastHud = key;
					setHud(next);
				}
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [cs, finish]);

	function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
		// Browser and system shortcuts (Cmd+L, Ctrl+S…) stay theirs.
		if (e.target !== rootRef.current || e.ctrlKey || e.metaKey || e.altKey)
			return;
		if (viewRef.current === "title") {
			if (e.code === "Enter" || e.code === "Space") {
				e.preventDefault();
				show("menu");
			}
			return;
		}
		if (e.code === "Escape" || e.code === "KeyP") {
			if (viewRef.current === "play") pause();
			else if (viewRef.current === "pause") show("play");
			e.preventDefault();
			return;
		}
		const action = KEYS[e.code];
		if (!action || viewRef.current !== "play") return;
		e.preventDefault();
		if (e.repeat) return;
		matchRef.current?.press(action);
	}
	function onKeyUp(e: ReactKeyboardEvent<HTMLDivElement>) {
		const action = KEYS[e.code];
		if (action) matchRef.current?.release(action);
	}
	const names = ["あなた", agent] as const;
	const sides = ["user", "agent"] as const;

	return (
		<div
			ref={rootRef}
			className={cn("drop-duel", className)}
			tabIndex={0}
			role="application"
			aria-label={`${title ?? "ぷにぷにドロップ"}。矢印キーで移動、Z と X で回転、上で一気に落とす、Esc で一時停止`}
			onKeyDown={onKeyDown}
			onKeyUp={onKeyUp}
			onBlur={(e) => {
				if (!rootRef.current?.contains(e.relatedTarget as Node | null)) pause();
			}}
		>
			<div className="drop-duel-header">
				<h2>{title ?? "ぷにぷにドロップ"}</h2>
				<p className="drop-duel-meta">
					{game > 0 ? `第${game}試合　` : ""}
					{MATCH_WINS}本先取・{LEVELS[level].label}
				</p>
			</div>
			{view === "title" ? (
				<div className="drop-duel-title-screen">
					<button
						type="button"
						className="drop-duel-title-stage"
						onClick={() => show("menu")}
						aria-label="ぷにぷにドロップ タイトル画面。クリックまたは Enter で対戦の準備へ進む"
					>
						<TitleAnimation />
					</button>
					<div className="drop-duel-title-bar">
						<p className="drop-duel-title-hint">
							クリック・Enter・Space で進む
						</p>
						<Button type="button" onClick={() => show("menu")}>
							はじめる
						</Button>
					</div>
				</div>
			) : (
				<>
					<div
						className="drop-duel-arena"
						style={
							{ "--drop-duel-gap": `${cs * GAP_CELLS}px` } as CSSProperties
						}
					>
						{([0, 1] as const).map((i) => (
							<DuelPanel
								key={sides[i]}
								side={sides[i]}
								name={names[i]}
								wins={wins[sides[i]]}
								incoming={hud.incoming[i]}
								score={hud.score[i]}
								nextRef={(el) => {
									canvases.current.nexts[i] = el;
								}}
								boardRef={(el) => {
									canvases.current.boards[i] = el;
								}}
							/>
						))}
						{view !== "play" && (
							<DuelCard
								view={view}
								agent={agent}
								level={level}
								onLevel={setLevel}
								wins={wins}
								winner={winner}
								onStart={start}
								onResume={() => {
									show("play");
									rootRef.current?.focus();
								}}
								onMenu={() => show("menu")}
								onTitle={() => show("title")}
							/>
						)}
					</div>
					<p className="drop-duel-keys">
						移動 ← →（A D）・回転 Z X（Q E）・速く落とす ↓・一気に落とす ↑ か
						Space・一時停止 Esc
					</p>
				</>
			)}
			{message ? <p className="drop-duel-message">{message}</p> : null}
			{showArena && (
				<div className="drop-duel-pad">
					{PAD.map(({ action, label, text }) => (
						<button
							key={action}
							type="button"
							aria-label={label}
							onPointerDown={(e) => {
								e.preventDefault();
								e.currentTarget.setPointerCapture?.(e.pointerId);
								if (viewRef.current === "play") matchRef.current?.press(action);
							}}
							onPointerUp={() => matchRef.current?.release(action)}
							onPointerCancel={() => matchRef.current?.release(action)}
						>
							{text}
						</button>
					))}
				</div>
			)}
		</div>
	);
}

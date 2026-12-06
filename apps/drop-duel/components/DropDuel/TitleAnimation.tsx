import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	AUTHORED_TOTAL,
	BH,
	BLOBS,
	type BlobColor,
	BW,
	BX,
	BY,
	CELL,
	cl,
	COLOR_KEYS,
	COLORS,
	cellX,
	cellY,
	CUES,
	FONT,
	lastY,
	MOTION,
	rnd,
	SETTLED_TITLE_TIME,
	SIM,
	squash,
	STAGE_HEIGHT,
	STAGE_WIDTH,
	TIMELINES,
} from "./titleTimeline";

function Blob({
	x,
	y,
	size,
	color,
	sx = 1,
	sy = 1,
	opacity = 1,
	face = true,
	flash = 0,
	blink = 0,
	children,
}: {
	x: number;
	y: number;
	size: number;
	color: BlobColor;
	sx?: number;
	sy?: number;
	opacity?: number;
	face?: boolean;
	flash?: number;
	blink?: number;
	children?: ReactNode;
}) {
	const [c, d] = COLORS[color];
	return (
		<div
			style={{
				position: "absolute",
				left: x - size / 2,
				top: y - size,
				width: size,
				height: size,
				transformOrigin: "50% 100%",
				transform: `scale(${sx},${sy})`,
				opacity,
			}}
		>
			<div
				style={{
					position: "absolute",
					inset: 0,
					borderRadius: "46% 46% 42% 42%",
					background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.85) 0 9%, rgba(255,255,255,0) 10%), radial-gradient(circle at 50% 40%, ${c} 0 55%, ${d} 100%)`,
					boxShadow: `inset 0 -${size * 0.06}px 0 ${d}, 0 ${size * 0.04}px ${size * 0.08}px rgba(0,0,0,0.25)`,
				}}
			/>
			{face &&
				[0.24, 0.56].map((l) => (
					<div
						key={`eye-${l}`}
						style={{
							position: "absolute",
							left: `${l * 100}%`,
							top: "34%",
							width: "20%",
							height: "27%",
							background: "#fff",
							borderRadius: "50%",
							transform: `scaleY(${1 - blink * 0.9})`,
						}}
					>
						<div
							style={{
								position: "absolute",
								right: "8%",
								bottom: "10%",
								width: "58%",
								height: "50%",
								background: "#1d1640",
								borderRadius: "50%",
							}}
						/>
					</div>
				))}
			{children}
			{flash > 0 && (
				<div
					style={{
						position: "absolute",
						inset: 0,
						borderRadius: "46%",
						background: "#fff",
						opacity: flash,
					}}
				/>
			)}
		</div>
	);
}

function NightBackdrop({ T }: { T: number }) {
	const stars: ReactNode[] = [];
	for (let i = 0; i < 60; i++) {
		const tw =
			0.35 + 0.65 * Math.abs(Math.sin(T * (0.8 + rnd(i + 3) * 1.6) + i));
		stars.push(
			<div
				key={`star-${i}`}
				style={{
					position: "absolute",
					left: rnd(i) * 2100 - 90,
					top: rnd(i + 100) * 1260 - 90,
					width: 3 + rnd(i + 7) * 5,
					height: 3 + rnd(i + 7) * 5,
					borderRadius: "50%",
					background: "#fff6d6",
					opacity: tw * 0.8,
				}}
			/>,
		);
	}
	return (
		<div
			style={{
				position: "absolute",
				left: -200,
				top: -200,
				width: 2320,
				height: 1480,
				background:
					"linear-gradient(180deg, #120c38 0%, #2c1f6e 60%, #4a2c84 100%)",
			}}
		>
			<div
				style={{
					position: "absolute",
					left: 200,
					top: 200,
					width: STAGE_WIDTH,
					height: STAGE_HEIGHT,
				}}
			>
				{stars}
			</div>
		</div>
	);
}

function Board({ T, faces }: { T: number; faces: boolean }) {
	const appear = MOTION.pop(T, CUES.Opening + 0.15, CUES.Opening + 0.75, 0, 1);
	const glows = SIM.chains.map((ch, k) => {
		const ck = CUES.Chain + 0.5 + k * 0.9 + 0.3;
		const o = T < ck ? 0 : Math.exp(-(T - ck) * 3.5) * 0.85;
		return (
			<div
				key={`glow-${k}-${ch.color}`}
				style={{
					position: "absolute",
					left: ch.cx - 360,
					top: ch.cy - 360,
					width: 720,
					height: 720,
					borderRadius: "50%",
					background: `radial-gradient(circle, ${COLORS[ch.color][0]} 0%, rgba(0,0,0,0) 65%)`,
					opacity: o,
				}}
			/>
		);
	});
	const blobs: ReactNode[] = [];
	const parts: ReactNode[] = [];
	for (const b of BLOBS) {
		const survivorIndex = SIM.survivors.indexOf(b.id);
		if (survivorIndex >= 0 && T >= CUES.Burst + survivorIndex * 0.06) continue;
		const tl = TIMELINES[b.id]!;
		if (T < tl.segs[0]!.t0) continue;
		if (tl.popT != null && T >= tl.popT + 0.5) {
			const dt = T - tl.popT - 0.3;
			if (dt < 0.7) {
				for (let i = 0; i < 7; i++) {
					const a = (i / 7) * Math.PI * 2 + b.id;
					const r = MOTION.enter(dt, 0, 0.7, 10, 120 + rnd(b.id * 9 + i) * 60);
					parts.push(
						<div
							key={`part-${b.id}-${i}`}
							style={{
								position: "absolute",
								left: tl.x + Math.cos(a) * r - 9,
								top: lastY(tl, tl.popT) - CELL / 2 + Math.sin(a) * r - 9,
								width: 18,
								height: 18,
								borderRadius: "50%",
								background: COLORS[b.color][0],
								opacity: 1 - dt / 0.7,
							}}
						/>,
					);
				}
			}
			continue;
		}
		const y = lastY(tl, T);
		let [sx, sy] = [1, 1];
		for (const s of tl.segs) {
			if (T >= s.t1) [sx, sy] = squash(T - s.t1, s.y1 - s.y0 > 300 ? 1.2 : 0.8);
		}
		let flash = 0;
		let scale = 1;
		let op = 1;
		if (tl.popT != null && T >= tl.popT) {
			const dt = T - tl.popT;
			if (dt < 0.3) flash = Math.sin((dt / 0.3) * Math.PI * 3) > 0 ? 0.75 : 0;
			else {
				scale = MOTION.enter(dt, 0.3, 0.5, 1, 1.45);
				op = 1 - (dt - 0.3) / 0.2;
				flash = 0.5;
			}
		}
		const ph = (T * 0.4 + rnd(b.id)) % 1;
		const blink = ph > 0.94 ? Math.sin(((ph - 0.94) / 0.06) * Math.PI) : 0;
		blobs.push(
			<Blob
				key={`blob-${b.id}`}
				x={tl.x}
				y={y + (scale - 1) * CELL * 0.5}
				size={CELL - 6}
				color={b.color}
				sx={sx * scale}
				sy={sy * scale}
				opacity={op}
				flash={flash}
				face={faces}
				blink={blink}
			/>,
		);
	}
	return (
		<div style={{ position: "absolute", inset: 0 }}>
			{glows}
			<div
				style={{
					position: "absolute",
					left: BX - 18,
					top: BY - 18,
					width: BW + 36,
					height: BH + 36,
					borderRadius: 34,
					background: "rgba(16,10,48,0.55)",
					border: "6px solid #8f7bff",
					boxShadow: "0 0 0 6px #241a5e, 0 30px 80px rgba(0,0,0,0.45)",
					transformOrigin: "50% 100%",
					transform: `scale(${appear})`,
					opacity: cl(appear * 2, 0, 1),
				}}
			/>
			{blobs}
			{parts}
		</div>
	);
}

function ChainText({ T }: { T: number }) {
	let k = -1;
	SIM.chains.forEach((_, i) => {
		if (T >= CUES.Chain + 0.5 + i * 0.9 + 0.3) k = i;
	});
	if (k < 0 || T > CUES.Burst + 0.5) return null;
	const t0 = CUES.Chain + 0.5 + k * 0.9 + 0.3;
	const s = MOTION.pop(T, t0, t0 + 0.3, 0.2, 1);
	const ch = SIM.chains[k]!;
	const size = 92 + k * 18;
	return (
		<div
			style={{
				position: "absolute",
				left: BX + BW + 50,
				top: cl(ch.cy - size, 200, 820),
				transformOrigin: "0% 50%",
				transform: `scale(${s}) rotate(${-6 + k * 1.5}deg)`,
				fontFamily: FONT,
				fontSize: size,
				lineHeight: 1,
				color: COLORS[ch.color][0],
				WebkitTextStroke: `${10 + k * 2}px #1d1640`,
				paintOrder: "stroke fill",
				whiteSpace: "nowrap",
				opacity: 1 - cl((T - CUES.Burst - 0.2) / 0.3, 0, 1),
			}}
		>
			{k + 1}れんさ!
		</div>
	);
}

function BurstLayer({ T, faces }: { T: number; faces: boolean }) {
	const dt = T - CUES.Burst;
	if (dt < 0 || T > CUES.Title + 0.2) return null;
	const items: ReactNode[] = [];
	SIM.survivors.forEach((id, i) => {
		const b = BLOBS[id]!;
		const t = Math.max(0, dt - i * 0.06);
		items.push(
			<Blob
				key={`surv-${id}`}
				x={cellX(b.col) + t * 520}
				y={cellY(b.row) - 1300 * t + 1500 * t * t}
				size={CELL - 6}
				color={b.color}
				face={faces}
				sx={1 - Math.min(t, 0.1)}
				sy={1 + Math.min(t, 0.1)}
			/>,
		);
	});
	for (let i = 0; i < 26; i++) {
		const t0 = 0.12 + rnd(i + 40) * 0.35;
		if (dt < t0) continue;
		const a = (i / 26) * Math.PI * 2 + rnd(i) * 0.4;
		const dist = MOTION.enter(dt, t0, t0 + 0.9, 0, 700 + rnd(i + 5) * 600);
		const size = MOTION.pop(dt, t0, t0 + 0.5, 20, 140 + rnd(i + 9) * 200);
		items.push(
			<Blob
				key={`burst-${i}`}
				x={960 + Math.cos(a) * dist}
				y={620 + Math.sin(a) * dist * 0.75 + size / 2}
				size={size}
				color={COLOR_KEYS[i % 4]!}
				face={faces}
			/>,
		);
	}
	return <div style={{ position: "absolute", inset: 0 }}>{items}</div>;
}

function TitleScene({ T, faces }: { T: number; faces: boolean }) {
	if (T < CUES.Title - 0.1) return null;
	const tt = T - CUES.Title;
	const zoom = 1 + cl(tt / 6, 0, 1) * 0.05;
	const kana = ["ぷ", "に", "ぷ", "に"] as const;
	const tiles = kana.map((k, i) => {
		const t0 = 0.35 + i * 0.16;
		const t1 = t0 + 0.42;
		const y = MOTION.fall(tt, t0, t1, -60, 470);
		const [sx, sy] = squash(tt - t1, 1.3);
		const bob = tt > t1 + 0.7 ? Math.sin((tt - t1) * 3 + i * 0.9) * 8 : 0;
		return tt < t0 ? null : (
			<Blob
				key={`tile-${k}-${i}`}
				x={600 + i * 240}
				y={y + bob}
				size={224}
				color={COLOR_KEYS[i]!}
				face={false}
				sx={sx}
				sy={sy}
			>
				<div
					style={{
						position: "absolute",
						inset: 0,
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
						paddingTop: 10,
						fontFamily: FONT,
						fontSize: 132,
						color: "#fff",
						WebkitTextStroke: "10px #1d1640",
						paintOrder: "stroke fill",
					}}
				>
					{k}
				</div>
			</Blob>
		);
	});
	const drop = [..."ドロップ"].map((ch, i) => {
		const t0 = 1.25 + i * 0.09;
		const s = MOTION.pop(tt, t0, t0 + 0.4, 0, 1);
		return (
			<span
				key={`drop-${ch}-${i}`}
				style={{
					display: "inline-block",
					transform: `scale(${s}) rotate(${(i % 2 ? 4 : -4) * s}deg)`,
				}}
			>
				{ch}
			</span>
		);
	});
	const hoppers = [140, 330, 1590, 1780].map((x, i) => {
		if (tt < 1.8) return null;
		const p = ((tt - 1.8) * 1.5 + i * 0.27) % 1;
		const h = Math.sin(Math.PI * p) * 130;
		const [sx, sy] = p < 0.12 ? [1.2, 0.82] : [0.94, 1.07];
		return (
			<Blob
				key={`hopper-${x}`}
				x={x}
				y={1020 - h}
				size={110}
				color={COLOR_KEYS[(i + 1) % 4]!}
				face={faces}
				sx={sx}
				sy={sy}
				opacity={MOTION.enter(tt, 1.8, 2.2, 0, 1)}
			/>
		);
	});
	const sub = MOTION.enter(tt, 2.0, 2.6, 0, 1);
	const pressOn = tt > 2.8 && Math.floor((tt - 2.8) * 2.4) % 2 === 0;
	return (
		<div
			style={{
				position: "absolute",
				inset: 0,
				overflow: "hidden",
				background: "linear-gradient(180deg, #ffe3ef 0%, #fff4d9 100%)",
			}}
		>
			<div
				style={{
					position: "absolute",
					inset: 0,
					transform: `scale(${zoom})`,
					transformOrigin: "50% 45%",
				}}
			>
				{[0, 1, 2, 3, 4].map((i) => (
					<div
						key={`bg-orb-${i}`}
						style={{
							position: "absolute",
							left: rnd(i + 60) * 1800 - 150 + Math.sin(T * 0.4 + i) * 40,
							top: rnd(i + 70) * 900 - 150,
							width: 380,
							height: 380,
							borderRadius: "50%",
							background: COLORS[COLOR_KEYS[i % 4]!]![0],
							opacity: 0.12,
						}}
					/>
				))}
				{tiles}
				<div
					style={{
						position: "absolute",
						left: 0,
						right: 0,
						top: 500,
						textAlign: "center",
						fontFamily: FONT,
						fontSize: 190,
						lineHeight: 1,
						color: "#5a3bd6",
						WebkitTextStroke: "16px #1d1640",
						paintOrder: "stroke fill",
						letterSpacing: 8,
					}}
				>
					{drop}
				</div>
				<div
					style={{
						position: "absolute",
						left: 0,
						right: 0,
						top: 735,
						textAlign: "center",
						fontFamily: FONT,
						fontSize: 40,
						letterSpacing: 22,
						color: "#1d1640",
						opacity: sub,
						transform: `translateY(${(1 - sub) * 20}px)`,
					}}
				>
					PUNI PUNI DROP
				</div>
				<div
					style={{
						position: "absolute",
						left: 0,
						right: 0,
						top: 880,
						textAlign: "center",
						fontFamily: FONT,
						fontSize: 46,
						letterSpacing: 10,
						color: "#ff4f6d",
						WebkitTextStroke: "8px #fff",
						paintOrder: "stroke fill",
						opacity: pressOn ? 1 : 0,
					}}
				>
					PRESS START
				</div>
				{hoppers}
			</div>
		</div>
	);
}

function Piece({ T, shake }: { T: number; shake: number }) {
	const faces = true;
	let s = MOTION.enter(T, CUES.Opening, CUES.Stack, 0.9, 1.0);
	const cx = 960;
	let cy = 540;
	if (T >= CUES.Stack) {
		s = MOTION.enter(T, CUES.Stack, CUES.Chain, 1.0, 1.12);
		cy = MOTION.enter(T, CUES.Stack, CUES.Chain, 540, 600);
	}
	if (T >= CUES.Chain) {
		s = MOTION.enter(T, CUES.Chain, CUES.Chain + 1.2, 1.12, 1.22);
		cy = MOTION.enter(T, CUES.Chain, CUES.Chain + 1.2, 600, 680);
	}
	if (T >= CUES.Burst) {
		s = MOTION.enter(T, CUES.Burst, CUES.Burst + 0.8, 1.22, 0.92);
		cy = MOTION.enter(T, CUES.Burst, CUES.Burst + 0.8, 680, 560);
	}
	let shx = 0;
	let shy = 0;
	SIM.chains.forEach((_, k) => {
		const dt = T - (CUES.Chain + 0.5 + k * 0.9 + 0.3);
		if (dt > 0 && dt < 0.5) {
			const a = Math.exp(-dt * 10) * (6 + k * 4) * shake;
			shx += Math.sin(dt * 70) * a;
			shy += Math.cos(dt * 55) * a;
		}
	});
	const white =
		T < CUES.Title
			? cl((T - CUES.Burst - 0.75) / 0.45, 0, 1)
			: 1 - cl((T - CUES.Title) / 0.55, 0, 1);
	const black = Math.max(
		1 - cl(T / 0.5, 0, 1),
		cl((T - (AUTHORED_TOTAL - 0.5)) / 0.5, 0, 1),
	);
	return (
		<div
			style={{
				position: "absolute",
				inset: 0,
				overflow: "hidden",
				background: "#120c38",
			}}
		>
			{T < CUES.Title + 0.2 && (
				<div
					style={{
						position: "absolute",
						inset: 0,
						transformOrigin: "0 0",
						transform: `translate(${960 + shx}px, ${540 + shy}px) scale(${s}) translate(${-cx}px, ${-cy}px)`,
					}}
				>
					<NightBackdrop T={T} />
					<Board T={T} faces={faces} />
					<ChainText T={T} />
					<BurstLayer T={T} faces={faces} />
				</div>
			)}
			<TitleScene T={T} faces={faces} />
			<div
				style={{
					position: "absolute",
					inset: 0,
					background: "#fffdf6",
					opacity: white,
					pointerEvents: "none",
				}}
			/>
			<div
				style={{
					position: "absolute",
					inset: 0,
					background: "#000",
					opacity: black,
					pointerEvents: "none",
				}}
			/>
		</div>
	);
}

/** Animated 16:9 title sequence for Puni Puni Drop. */
export function TitleAnimation({ time }: { time?: number }) {
	const frameRef = useRef<HTMLDivElement>(null);
	const [width, setWidth] = useState(640);
	const [elapsed, setElapsed] = useState(0);
	const reduced =
		typeof window !== "undefined" &&
		Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);

	useEffect(() => {
		const el = frameRef.current;
		if (!el) return;
		const measure = () => {
			if (el.clientWidth > 0) setWidth(el.clientWidth);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (time !== undefined || reduced) return;
		let frame = 0;
		let last = performance.now();
		let t = 0;
		const tick = (now: number) => {
			const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
			last = now;
			t = (t + dt) % AUTHORED_TOTAL;
			setElapsed(t);
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [time, reduced]);

	const activeTime =
		time !== undefined ? time : reduced ? SETTLED_TITLE_TIME : elapsed;
	const scale = width / STAGE_WIDTH;

	return (
		<div ref={frameRef} className="drop-duel-stage-frame" aria-hidden="true">
			<div
				style={{
					position: "absolute",
					left: 0,
					top: 0,
					width: STAGE_WIDTH,
					height: STAGE_HEIGHT,
					transformOrigin: "0 0",
					transform: `scale(${scale})`,
				}}
			>
				<Piece T={activeTime} shake={reduced ? 0 : 1} />
			</div>
		</div>
	);
}

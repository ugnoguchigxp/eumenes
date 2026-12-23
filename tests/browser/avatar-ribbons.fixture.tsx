import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import GlbAvatarBackground from "../../web/src/components/domains/conversation/GlbAvatarBackground";
import { AvatarStage } from "../../web/src/components/domains/conversation/AvatarStage";
import {
	createAerial,
	createSpace,
	createSubmarine,
	createTrain,
	createWalk,
	defaultSubmarineChoice,
	defaultTrainChoice,
	defaultSceneryChoice,
	defaultFlightChoice,
	defaultWalkChoice,
	type AvatarVision,
	type FlightChoice,
	type SceneryChoice,
	type SubmarineChoice,
	type TrainChoice,
	type AvatarCue,
	type AvatarOutfit,
	type AvatarThemeKind,
	type RibbonStrength,
	type Space,
	type Submarine,
	type WalkChoice,
} from "../../web/src/domains/avatar";
import { createJourney, jump, shoalsMet } from "@eumenes/backdrops/testing";
import "../../web/src/app.css";

type Scene = {
	interactive?: boolean;
	cue: AvatarCue | null;
	phase: "neutral" | "listening" | "thinking";
	theme: AvatarThemeKind;
	strength: RibbonStrength;
	color: string | null;
	image: string | null;
	train: TrainChoice;
	aiLab: SceneryChoice;
	submarine: SubmarineChoice;
	flight: FlightChoice;
	walk: WalkChoice;
	vision: AvatarVision;
	outfit: AvatarOutfit;
	/** The other figure, with "?glb"; at first the address says which ("&batler"). */
	batler: boolean;
};

declare global {
	interface Window {
		/** Drives what the background is told, as the conversation would. */
		ribbonScene: (next: Partial<Scene>) => void;
		/** Sets the voyage through space off for the next system now. */
		spaceJump: () => void;
		spaceFlight: () => Space["flight"] | undefined;
		/** Where the submarine's voyage is: seconds, dive, stage and sight. */
		submarinePlace: () => Submarine["place"] | undefined;
		/** The first dives of the voyage "?seed=" makes: each one's sight, stages and meetings. */
		submarineDives: (count: number) => {
			index: number;
			kind: string;
			/** The depth of its floor. */
			depth: number;
			round: [number, number];
			legs: Record<string, [number, number]>;
			encounters: { kind: string; start: number; end: number }[];
			/** When the craft is level with each shoal it meets, and whether it goes through. */
			shoals: { level: number; through: boolean }[];
		}[];
	}
}

/** A transparent stand-in for the model: the ribbons behind it are all that shows. */
async function createModel(host: HTMLElement) {
	const canvas = document.createElement("canvas");
	canvas.className = "stand-in-model";
	host.append(canvas);
	return {
		canvas,
		resize() {},
		render() {},
		dispose: () => canvas.remove(),
	};
}

/** The same voyage every time ("?seed=" chooses another), and one the test can send on its way. */
function createSpaceLayer(host: HTMLElement, onLost?: () => void) {
	const seed = Number(new URLSearchParams(location.search).get("seed") ?? 1);
	const space: Space | null = createSpace(host, onLost, seed);
	// The shortest tunnel: the test knows when the next system has arrived.
	window.spaceJump = () => space?.depart(jump.tunnel);
	window.spaceFlight = () => space?.flight;
	return space;
}

/** The same line every time; "?hour=" fixes the local time and "?start=" the place on the line. */
function createTrainLayer(host: HTMLElement, onLost?: () => void) {
	const query = new URLSearchParams(location.search);
	const hour = Number(query.get("hour") ?? 12);
	const now = new Date(2026, 11, 18, Math.floor(hour), (hour % 1) * 60);
	return createTrain(host, onLost, {
		seed: Number(query.get("seed") ?? 42),
		start: Number(query.get("start") ?? 0),
		now: () => now,
	});
}

/** The same voyage every time; "?start=" starts it that many seconds in, "?hour=" fixes the local time. */
function createSubmarineLayer(host: HTMLElement, onLost?: () => void) {
	const query = new URLSearchParams(location.search);
	const hour = Number(query.get("hour") ?? 12);
	const now = new Date(2026, 6, 1, Math.floor(hour), (hour % 1) * 60);
	const submarine = createSubmarine(host, onLost, {
		seed: Number(query.get("seed") ?? 7),
		start: Number(query.get("start") ?? 0),
		now: () => now,
	});
	window.submarinePlace = () => submarine.place;
	return submarine;
}

/** The same flight every time ("?seed="); "?hour=" fixes the local time. */
function createFlightLayer(host: HTMLElement, onLost?: () => void) {
	const query = new URLSearchParams(location.search);
	const hour = Number(query.get("hour") ?? 12);
	const now = new Date(2026, 6, 1, Math.floor(hour), (hour % 1) * 60);
	let order = Number(query.get("seed") ?? 5);
	return createAerial(host, onLost, {
		seed: Number(query.get("seed") ?? 5),
		now: () => now,
		random: () => ((order = (order * 16807) % 2147483647) % 1000) / 1000,
	});
}

/** The same walk every time; "?start=" the place on the road, "?hour=" fixes the local time. */
function createWalkLayer(host: HTMLElement, onLost?: () => void) {
	const query = new URLSearchParams(location.search);
	const hour = Number(query.get("hour") ?? 12);
	const now = new Date(2026, 6, 1, Math.floor(hour), (hour % 1) * 60);
	return createWalk(host, onLost, {
		seed: Number(query.get("seed") ?? 7),
		start: Number(query.get("start") ?? 0),
		now: () => now,
	});
}

window.submarineDives = (count) => {
	const journey = createJourney(
		Number(new URLSearchParams(location.search).get("seed") ?? 7),
	);
	const dives = [];
	for (let t = 0; dives.length < count;) {
		const dive = journey.diveAt(t);
		dives.push({
			index: dive.index,
			kind: dive.sight.kind,
			depth: dive.sight.floorDepth,
			round: [dive.round.from, dive.round.to] as [number, number],
			legs: Object.fromEntries(
				dive.legs.map((leg) => [
					leg.stage,
					[leg.start, leg.end] as [number, number],
				]),
			),
			encounters: dive.encounters.map(({ kind, start, end }) => ({
				kind,
				start,
				end,
			})),
			shoals: shoalsMet(dive).map(({ level, through }) => ({
				level,
				through,
			})),
		});
		t = dive.end + 0.01;
	}
	return dives;
};

type Props = Parameters<typeof GlbAvatarBackground>[0];
/**
 * "?glb": the real 3D figure in front of the ribbons, instead of the transparent stand-in; with
 * "&fixed" the train, the walk and the flight are the same every time behind it, too.
 */
const Background = new URLSearchParams(location.search).has("glb")
	? (props: Props) => (
			<GlbAvatarBackground
				{...props}
				createSpaceLayer={createSpaceLayer}
				createSubmarineLayer={createSubmarineLayer}
				{...(new URLSearchParams(location.search).has("fixed") && {
					createTrainLayer,
					createWalkLayer,
					createFlightLayer,
				})}
			/>
		)
	: (props: Props) => (
			<AvatarStage
				{...props}
				createModel={createModel}
				createSpaceLayer={createSpaceLayer}
				createTrainLayer={createTrainLayer}
				createSubmarineLayer={createSubmarineLayer}
				createWalkLayer={createWalkLayer}
				createFlightLayer={createFlightLayer}
			/>
		);

function Shell() {
	const [scene, setScene] = useState<Scene>({
		cue: null,
		phase: "neutral",
		theme: "ribbons",
		strength: "standard",
		color: null,
		image: null,
		train: defaultTrainChoice,
		aiLab: defaultSceneryChoice,
		submarine: defaultSubmarineChoice,
		flight: defaultFlightChoice,
		walk: defaultWalkChoice,
		vision: "none",
		outfit: "maid",
		batler: new URLSearchParams(location.search).has("batler"),
	});
	useEffect(() => {
		window.ribbonScene = (next) => setScene((now) => ({ ...now, ...next }));
	}, []);
	return (
		<main style={{ height: "100%", display: "flex", flexDirection: "column" }}>
			<section
				className="chat-panel"
				data-chat-hidden={scene.interactive ?? true}
				style={{ flex: 1 }}
			>
				<Background
					kind={scene.batler ? "glb-batler" : "glb-maid"}
					active
					interactive={scene.interactive ?? true}
					cue={scene.cue}
					wardrobe={{
						worn: scene.outfit,
						error: null,
						onWear: (outfit) => setScene((now) => ({ ...now, outfit })),
					}}
					phase={scene.phase}
					backdrop={{
						url: scene.image,
						color: scene.color,
						busy: false,
						onPick() {},
						onClear: () => setScene((now) => ({ ...now, image: null })),
						onColor: async (color) => {
							setScene((now) => ({ ...now, color }));
							return true;
						},
						onReset: () =>
							setScene((now) => ({ ...now, color: null, image: null })),
					}}
					theme={{
						kind: scene.theme,
						ribbons: scene.strength,
						vision: scene.vision,
						onVision: (vision) => setScene((now) => ({ ...now, vision })),
						walk: scene.walk,
						onWalk: (next) =>
							setScene((now) => ({ ...now, walk: { ...now.walk, ...next } })),
						onWalkReset: () =>
							setScene((now) => ({ ...now, walk: defaultWalkChoice })),
						onKind: (theme) => setScene((now) => ({ ...now, theme })),
						onRibbons: (strength) => setScene((now) => ({ ...now, strength })),
						aiLab: scene.aiLab,
						onAiLab: (next) =>
							setScene((now) => ({ ...now, aiLab: { ...now.aiLab, ...next } })),
						onAiLabReset: () =>
							setScene((now) => ({ ...now, aiLab: defaultSceneryChoice })),
						flight: scene.flight,
						onFlight: (next) =>
							setScene((now) => ({
								...now,
								flight: { ...now.flight, ...next },
							})),
						onFlightReset: () =>
							setScene((now) => ({ ...now, flight: defaultFlightChoice })),
						train: scene.train,
						onTrain: (next) =>
							setScene((now) => ({ ...now, train: { ...now.train, ...next } })),
						onTrainReset: () =>
							setScene((now) => ({ ...now, train: defaultTrainChoice })),
						submarine: scene.submarine,
						onSubmarine: (next) =>
							setScene((now) => ({
								...now,
								submarine: { ...now.submarine, ...next },
							})),
						onSubmarineReset: () =>
							setScene((now) => ({
								...now,
								submarine: defaultSubmarineChoice,
							})),
					}}
				/>
			</section>
		</main>
	);
}

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<Shell />
	</StrictMode>,
);

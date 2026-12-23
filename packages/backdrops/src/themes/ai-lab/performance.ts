import { CatmullRomCurve3, MathUtils, Vector3 } from "three";
import { steps } from "../../parts/steps";
import { focus } from "./layout.json";
import { labCamera } from "./camera";

// Blender floor coordinates in metres, increasing Y away from the viewer.
// Enter the aisle from behind the bench. The projector's bottom step has radius 1.4 m.
const inspection = new Vector3(6.61, 5.21, 0);
// Transfer weight toward the table with the final foot change. A walking
// skirt needs 34 cm of space at the worktop, a settled one needs 31 cm.
const stepIn = 0.015;
const path = new CatmullRomCurve3(
	[
		[7.78, 6.91],
		[7.33, 7.018],
		[7.05, 6.95],
		[6.88, 6.67],
		[6.86, 6.18],
		[6.82, 5.71],
		[inspection.x, inspection.y],
		[6.29, 4.74],
		[5.75, 4.12],
		// Round the right corner of the viewer's desk, leaving the skirt
		// clear of the edge at X=4.4 and the monitor behind the shoulder.
		[5.16, 3.59],
		[4.88, 3.17],
		[4.78, 2.78],
		[4.752, 2.335],
	].map(([x, y]) => new Vector3(x, y, 0)),
);
// Accumulate the distance at a control point rather than interpreting
// the spline's nonuniform parameter as metres.
const samplesPerSegment = 50;
path.arcLengthDivisions = (path.points.length - 1) * samplesPerSegment;
const stationIndex = path.points.findIndex((p) => p.equals(inspection));
const stops = {
	bench: 0,
	inspect: path.getLengths()[stationIndex * samplesPerSegment]!,
	desk: path.getLength(),
};
type Station = keyof typeof stops;
type Activity = Station | "notice" | "turn" | "walk";
const smooth = MathUtils.smoothstep;
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type LabPose = {
	activity: Activity;
	/** Clip seconds except for a walk, whose two-step phase is measured in cycles. */
	sample: number;
	x: number;
	y: number;
	yaw: number;
	gaze: number;
	tilt: number;
};

/** One clock for the experiment, the hand and the steps. No wall clock or speech text. */
export function createLabPerformance() {
	const at = new Vector3(),
		direction = new Vector3();
	let activity: Activity = "bench",
		goal: Station = "bench",
		resume: Station = "bench";
	let distance = 0,
		elapsed = 0,
		previous: number | undefined,
		attention = 0,
		transfer = 0;
	let yaw = 0,
		startYaw = 0,
		rotation = 0,
		duration = 0,
		gaze = 0,
		tilt = 0;
	let start = 0,
		advance = 0,
		measure = 0,
		trace = 0;
	const pos = () => path.getPointAt(distance / stops.desk, at);
	const faceCamera = (inset = 0) =>
		Math.atan2(labCamera.x - at.x + inset, at.y - labCamera.y);
	const heading = () => {
		path.getTangentAt(distance / stops.desk, direction);
		return (
			Math.atan2(direction.x, -direction.y) +
			(stops[goal] < distance ? Math.PI : 0)
		);
	};
	function begin(next: Activity) {
		activity = next;
		elapsed = 0;
	}
	function pivot() {
		const ahead = Math.abs(stops[goal] - distance) > 1e-5;
		const target = ahead
			? heading()
			: goal === "desk"
				? faceCamera(stepIn)
				: goal === "bench"
					? 0
					: Math.atan2(focus.x - at.x, at.y - focus.y);
		startYaw = yaw;
		rotation = angle(target - yaw);
		duration = 0.32 + Math.abs(rotation) * 0.34;
		begin("turn");
	}
	function depart(next: Station) {
		goal = next;
		if (goal !== "desk") resume = goal;
		pivot();
	}
	function walk() {
		start = distance;
		advance = stops[goal] - distance;
		duration = Math.abs(advance) / (steps.walk.stride * steps.walk.rate) + 0.34;
		begin("walk");
	}
	return {
		get measure() {
			return measure;
		},
		get trace() {
			return trace;
		},
		step(time: number, engaged: boolean): LabPose {
			// A suspended tab mustn't skip a turn or jump across the room on resume.
			const dt =
				previous === undefined ? 0 : MathUtils.clamp(time - previous, 0, 0.1);
			previous = time;
			elapsed += dt;
			attention = engaged ? 9 : Math.max(0, attention - dt);
			pos();
			if (engaged && goal !== "desk") {
				// Stop before turning, even halfway back to the instruments.
				goal = "desk";
				begin("notice");
			}
			switch (activity) {
				case "bench":
					if (elapsed >= 8) depart("inspect");
					break;
				case "inspect":
					if (elapsed >= 8.5) depart("bench");
					break;
				case "desk":
					if (!attention && elapsed >= 3.2) depart(resume);
					break;
				case "notice":
					if (elapsed >= 0.74) pivot();
					break;
				case "turn":
					yaw = startYaw + rotation * smooth(elapsed / duration, 0, 1);
					if (elapsed >= duration) {
						if (Math.abs(distance - stops[goal]) < 1e-5) begin(goal);
						else walk();
					}
					break;
				case "walk": {
					// Trapezoidal velocity, integrating the acceleration at both ends.
					const ramp = Math.min(0.34, duration * 0.5);
					const t = Math.min(duration, elapsed);
					const run =
						t < ramp
							? (t * t) / (2 * ramp)
							: t > duration - ramp
								? duration - ramp - (duration - t) ** 2 / (2 * ramp)
								: t - ramp / 2;
					// Use the exact endpoint to keep the last sample inside the spline.
					distance =
						elapsed >= duration
							? stops[goal]
							: start + (advance * run) / (duration - ramp);
					pos();
					if (elapsed >= duration) pivot();
					else yaw += angle(heading() - yaw);
					break;
				}
			}
			const settled =
				distance === stops.desk &&
				goal === "desk" &&
				(activity === "desk" ||
					(activity === "turn" && elapsed > duration * 0.45));
			transfer = MathUtils.clamp(transfer + (settled ? dt : -dt) / 0.32, 0, 1);
			const inset = stepIn * smooth(transfer, 0, 1);
			const looking = goal === "desk" && activity !== "desk";
			const target = looking
				? MathUtils.clamp(angle(faceCamera(inset) - yaw), -1.04, 1.04)
				: 0;
			gaze += (target - gaze) * (1 - Math.exp(-dt / 0.128));
			tilt +=
				((activity === "desk" ? 0.15 : looking ? 0.039 : 0) - tilt) *
				(1 - Math.exp(-dt / 0.29));
			const envelope = (open: number, close: number) =>
				smooth(elapsed, open, open + 0.35) *
				(1 - smooth(elapsed, close - 0.44, close));
			measure =
				activity === "bench"
					? envelope(4.32, 5.92)
					: Math.max(0, measure - 3 * dt);
			trace =
				activity === "inspect"
					? envelope(1.8, 5.4)
					: Math.max(0, trace - 3 * dt);
			const sample =
				activity === "walk"
					? (0.25 + Math.abs(distance - start) / (2 * steps.walk.stride)) % 1
					: activity === "turn"
						? elapsed / duration
						: elapsed;
			return { activity, sample, x: at.x - inset, y: at.y, yaw, gaze, tilt };
		},
	};
}

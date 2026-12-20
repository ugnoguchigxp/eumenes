import type { StewardDeps } from "./types";
import type { Wake } from "./wake";

const CHECK_AGAIN_MS = 15_000;
const MAX_WAIT_MS = 300_000;

const CONNECTION_DEFERRED = new Set([
	"local_timeout",
	"deadline_exceeded",
	"gateway_timeout",
	"llm_stream_stalled",
	"network_unavailable",
	"larm_base_url_unconfigured",
	"larm_connection_failed",
	"larm_connection_expired",
	"larm_connection_released",
	"larm_connect_timeout",
	"larm_renew_expired",
	"larm_expired",
	"larm_control_410",
]);

export function curationWaitReason(code: string) {
	if (
		/^larm_(?:(?:control|inference)_40[13]|unconfigured|credential_expired)$/.test(
			code,
		)
	)
		return "authorization_required";
	if (
		/^larm_(profile_missing|catalog_(invalid|provider_missing)|control_404)$/.test(
			code,
		)
	)
		return "profile_unavailable";
	if (
		code === "on_demand_busy" ||
		code === "larm_control_409" ||
		/^larm_(capacity_|provider_(?:not_ready|failed)$|queue_full$|(?:renew|connection)_busy$|(?:control|inference)_429$)/.test(
			code,
		)
	)
		return "capacity_unavailable";
	if (
		CONNECTION_DEFERRED.has(code) ||
		/^larm_(?:control|inference)_(?:408|5[0-9]{2})$/.test(code)
	)
		return "connection_unavailable";
}

type WaitReason = NonNullable<ReturnType<typeof curationWaitReason>>;

/** The retry clock is shared by the enabled stages. The durable backlog lives in their source domains. */
export function createCurationAvailability(deps: StewardDeps, wake: Wake) {
	type State = {
		key: string;
		reason: "checking" | "ready" | WaitReason;
		model: string | null;
		lastModel?: string;
		retryAt: number;
		failures: number;
		probe?: AbortController;
	};
	let state: State | undefined;

	function current() {
		const key = deps.localCurationConnection?.();
		if (state?.key !== key) {
			state?.probe?.abort();
			state = key
				? { key, reason: "checking", model: null, retryAt: 0, failures: 0 }
				: undefined;
		}
		return state;
	}

	function wait(target: State, reason: WaitReason) {
		target.reason = reason;
		target.retryAt =
			deps.nowMs() +
			Math.min(MAX_WAIT_MS, CHECK_AGAIN_MS * 2 ** Math.min(target.failures, 5));
		target.failures++;
		wake.at(target.retryAt);
	}

	function ready() {
		const check = deps.checkLocalCuration;
		if (!check) return true;
		const target = current();
		if (!target) return false;
		const now = deps.nowMs();
		if (now < target.retryAt) {
			wake.at(target.retryAt);
			return target.reason === "ready";
		}
		if (target.probe) return false;
		const probe = new AbortController();
		target.probe = probe;
		// Start after the synchronous writer callback. This never borrows a generation slot.
		void Promise.resolve().then(async () => {
			try {
				probe.signal.throwIfAborted();
				const { model } = await check(probe.signal);
				if (probe.signal.aborted || current() !== target) return;
				target.reason = "ready";
				target.model = model;
				target.retryAt = deps.nowMs() + CHECK_AGAIN_MS;
				wake.at(deps.nowMs());
			} catch (error) {
				if (probe.signal.aborted || current() !== target) return;
				wait(
					target,
					curationWaitReason(error instanceof Error ? error.message : "") ??
						"connection_unavailable",
				);
			} finally {
				target.probe = undefined;
			}
		});
		return false;
	}

	return {
		ready,
		recheck() {
			const target = current();
			if (target) target.retryAt = 0;
		},
		status() {
			const target = current();
			return {
				reason: target?.reason ?? "unconfigured",
				model: target?.model ?? null,
				lastModel: target?.lastModel ?? null,
			};
		},
		defer(reason: WaitReason) {
			const target = current();
			if (target) wait(target, reason);
		},
		succeeded(model?: string) {
			const target = current();
			if (target) {
				target.failures = 0;
				if (model) target.lastModel = model;
			}
		},
	};
}

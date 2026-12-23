/** Prints what /api/monitoring/snapshot answers when LARM may not read the CPU. */
import idleMonitoring from "../../../spec/reference/larm-monitoring-v1/snapshot-idle.json";
import cancelledEvents from "../../../spec/reference/larm-monitoring-v1/events-cancelled.json";
import {
	monitoringSnapshotSchema,
	monitoringEventsSchema,
} from "../../../api/domains/larm/contracts/monitoring-v1";
import { emptyLarm } from "../../../api/domains/monitoring/contracts/larm";
import { larmView } from "../../../api/domains/monitoring/service/larm-history";
import { larmItems } from "../../../api/domains/monitoring/service/larm-items";

const sample = monitoringSnapshotSchema.parse(idleMonitoring);
const unavailable = sample.nodes[0]!.cpu.utilization;
unavailable.status = "permission_denied";
unavailable.observedAt = null;
unavailable.interval = null;
delete unavailable.value;
const now = Date.parse(sample.generatedAt),
	state = emptyLarm(now);
state.snapshot = sample;
state.snapshotReceivedAt = now;
state.bootEpoch = sample.bootEpoch;
state.snapshotStatus = state.eventsStatus = { status: "ok", at: now };
const { events, ...pageInfo } = monitoringEventsSchema.parse(cancelledEvents);
state.page = pageInfo;
const view = larmView(state, events);
console.log(
	JSON.stringify({
		observedAt: now,
		items: larmItems(view, {}, now),
		larm: view,
	}),
);

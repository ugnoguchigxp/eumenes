import { test, expect } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DiscoveryContext, DiscoveryPlan } from "eumenes-agency/agenda";
import {
	openDialogueStore,
	removeDialogueStore,
} from "../../domains/dialogue/test/store.fixture";
import {
	discoveryJournal,
	interestRecords,
	setInitiativeControl,
	curiosityStorage,
	discoveryScope,
} from "../../domains/dialogue";
import { createIdleWatch } from "./registered-goals";
import { agendaFixture } from "./always-on.fixture";
import { createDiscoveryDrive, type DrivePorts } from "./curiosity-drive";
import {
	discovery,
	observation,
	localMethod,
} from "./curiosity-knowledge.fixture";
import { settle, waitFor } from "../../infrastructure/wait-for";
import type { Materials } from "./curiosity-material";

const integration = test.skipIf(
	!existsSync(
		join(
			import.meta.dir,
			"../../../node_modules/eumenes-curiosity/dist/graph/index.js",
		),
	),
);
type Stage = NonNullable<
	ReturnType<DrivePorts["settings"]>["initiative"]
>["curiosity"];
function fixture(stage: Stage) {
	const f = openDialogueStore("discovery-drive-");
	let at = 5,
		resources = true,
		reads = 0,
		captures = 0;
	const called: DiscoveryContext[] = [],
		observed: DiscoveryPlan[] = [];
	const method = localMethod(() => {
		reads++;
		return false;
	});
	const materials: Materials = {
		observations: [observation("sample")],
		methods: [method],
		nextAt: null,
	};
	const now = () => at;
	let awake: (() => void) | undefined;
	let pause: (() => Promise<void>) | undefined;
	const ports: DrivePorts = {
		store: f.store,
		now,
		idle: createIdleWatch(undefined, now),
		settings: () => ({
			actions: { enabled: true, dailyLimit: 3, maxConcurrent: 1 },
			interests: [],
			emotion: false,
			initiative: {
				memoryChanges: true,
				goalInitiative: true,
				automaticReports: true,
				experience: stage !== "observe",
				curiosity: stage,
				dailyCostLimit: 0,
				runCostLimit: 0,
				timeZone: "Asia/Tokyo",
			},
		}),
		available: () => ({
			work: "clear",
			conversations: "clear",
			resources: resources ? "free" : "reserved",
		}),
		materials: () => {
			captures++;
			return materials;
		},
		subscribe: (fn) => {
			awake = fn;
			return () => {
				awake = undefined;
			};
		},
		observe: (plan) => observed.push(plan),
		llm: {
			async complete(r) {
				const data = JSON.parse(r.prompt) as DiscoveryContext;
				called.push(data);
				await pause?.();
				const fresh = data.observations.find((o) => o.fresh)!;
				const decision = discovery(fresh.ref);
				decision.question!.methodRefs = [method.ref];
				decision.question!.alternatives = [
					{ prediction: true, decision: "keep" },
					{ prediction: false, decision: "compare" },
				];
				if (fresh.origin === "check") {
					decision.question = null;
					decision.interest = null;
					decision.share = data.allowSharing
						? { finding: data.knowledge[0]!.ref, whyNow: "plan changed" }
						: null;
				} else if (data.interests.length) {
					const it = data.interests[0]!;
					decision.interest!.existing = { id: it.id, revision: it.revision };
					decision.interest!.status = "active";
					decision.question = null;
				}
				return {
					value: r.schema.parse(decision),
					model: "",
					inputTokens: 1,
					outputTokens: 1,
					cacheReadTokens: 0,
					latencyMs: 0,
				};
			},
		},
	};
	const drive = createDiscoveryDrive(ports);
	const start = () => drive.connect(() => "clear");
	return {
		f,
		drive,
		ports,
		called,
		observed,
		pause: (fn: () => Promise<void>) => (pause = fn),
		start,
		reads: () => reads,
		captures: () => captures,
		materials,
		clock: (t: number) => (at = t),
		wake: () => awake?.(),
		resource: (free: boolean) => (resources = free),
		journal: () => f.store.read((db) => discoveryJournal(db)),
		close: async () => {
			await f.store.close();
			removeDialogueStore(f.dir);
		},
	};
}
integration(
	"off, observe and record are distinct boundaries; no active conversation, research or external grant is manufactured",
	async () => {
		for (const mode of ["off", "observe", "record"] as const) {
			const x = fixture(mode);
			try {
				const worker = x.start();
				x.resource(false);
				await worker.step();
				expect(x.called).toHaveLength(0);
				x.resource(true);
				await worker.step();
				await worker.step();
				worker.close();
				const again = x.start();
				await again.step();
				again.close();
				expect(x.called).toHaveLength(mode === "off" ? 0 : 1);
				if (mode === "off") expect(x.captures()).toBe(0);
				expect(x.reads()).toBe(0);
				expect(x.observed).toHaveLength(mode === "observe" ? 1 : 0);
				expect(x.journal().questions).toHaveLength(mode === "record" ? 1 : 0);
				expect(x.f.store.read((db) => interestRecords(db))).toHaveLength(
					mode === "record" ? 1 : 0,
				);
				expect(
					!!x.f.store.read((db) =>
						curiosityStorage.previous(db, discoveryScope()),
					),
				).toBe(mode === "record");
			} finally {
				await x.close();
			}
		}
	},
);
integration(
	"an idle agenda with zero goals and messages reviews a correction and reuses its conclusion without a new order",
	async () => {
		const x = fixture("share");
		const agenda = await agendaFixture({ curiosity: x.drive });
		try {
			await agenda.start();
			await waitFor(() => x.journal().opportunities.length > 0, {
				timeout: 2500,
			});
			expect(x.reads()).toBe(1);
			expect(x.called).toHaveLength(2);
			expect(x.called[0]!.interests).toHaveLength(0);
			expect(x.called[0]!.knowledge).toHaveLength(0);
			expect(x.called[1]!.knowledge[0]).toMatchObject({
				status: "settled",
				answers: [{ kind: "boolean", value: false }],
			});
			expect(x.drive.judgment("other")).toBeNull();
			expect(x.drive.judgment("conversation-sample")).toContain("plan changed");
			x.clock(86400000);
			x.wake();
			await settle();
			expect(x.called).toHaveLength(2);
			x.materials.observations.push(
				observation("another", "new source", 86000000),
			);
			x.wake();
			await waitFor(() => x.journal().seen.includes("another"), {
				timeout: 2000,
			});
			expect(
				x.f.store.read((db) => interestRecords(db))[0]?.interest.status,
			).toBe("active");
			expect(x.reads()).toBe(1);
			await x.f.store.write((db) =>
				setInitiativeControl(db, 86400001, {
					target: { scope: "profile" },
					kind: "experience",
					operationId: crypto.randomUUID(),
					action: { type: "stop", untilMs: null },
					expectedRevision: 0,
				}),
			);
			x.materials.observations.push(observation("blocked"));
			x.wake();
			await settle();
			expect(x.called).toHaveLength(3);
			expect(x.drive.judgment("conversation-sample")).toBeNull();
		} finally {
			await agenda.close();
			await x.close();
		}
	},
);
integration(
	"an in-flight plan cannot survive an authority or source version change",
	async () => {
		const x = fixture("local");
		const worker = x.start();
		try {
			x.pause(async () => {
				x.materials.observations = [observation("replacement")];
			});
			await worker.step();
			expect(x.journal().revision).toBe(0);
			expect(x.reads()).toBe(0);
			expect(x.f.store.read((db) => interestRecords(db))).toHaveLength(0);
		} finally {
			worker.close();
			await x.close();
		}
	},
);

integration(
	"a foreground interruption leaves a single unevaluated version for the next idle interval",
	async () => {
		const x = fixture("record");
		let busy = false;
		const start = () => x.drive.connect(() => (busy ? "foreground" : "clear"));
		const w = start();
		try {
			x.pause(async () => {
				busy = true;
				w.interrupt();
			});
			await expect(w.step()).rejects.toThrow();
			expect(x.journal().seen).toHaveLength(0);
			w.close();
			busy = false;
			x.pause(async () => {});
			x.clock(130000);
			const next = start();
			try {
				await next.step();
				await next.step();
				expect(x.journal().seen).toEqual(["sample"]);
				expect(x.called).toHaveLength(2);
				expect(x.journal().questions).toHaveLength(1);
			} finally {
				next.close();
			}
		} finally {
			w.close();
			await x.close();
		}
	},
);
integration(
	"an invalid proposal does not run again after unrelated notifications or a restart",
	async () => {
		const x = fixture("record");
		const w = x.start();
		try {
			x.pause(async () => {
				throw Error("malformed response");
			});
			await expect(w.step()).rejects.toThrow("malformed response");
			w.close();
			x.clock(86400000);
			const next = x.start();
			try {
				await next.step();
				expect(x.called).toHaveLength(1);
				expect(x.journal().revision).toBe(0);
			} finally {
				next.close();
			}
		} finally {
			w.close();
			await x.close();
		}
	},
);

import type { createAgendaHearing } from "./always-on-heard";
import { cancelThinking } from "./always-on-thinking";

import { type AgendaScope } from "./always-on-scope";

import type { AgendaHostState } from "./always-on-runtime";
export function disposeAgendaScope(
	hearing: ReturnType<typeof createAgendaHearing>,
	clearTimer: (id: unknown) => void,
	c: AgendaScope,
) {
	hearing.dispose(c);
	c.closed.abort();
	if (c.timer !== undefined) clearTimer(c.timer);
	c.timer = undefined;
}

export function invalidateAgendaScope(
	state: AgendaHostState,
	idleWaiters: Set<() => void>,
	c: AgendaScope,
) {
	c.generation++;
	cancelThinking(c);
	c.controller?.abort();
	if (state.goalStep?.scope === c) state.goalStep.controller.abort();
	c.revision++;
	for (const look of idleWaiters) look();
}

export function syncAgendaBusy(ctx: {
	state: AgendaHostState;
	convs: Map<string, AgendaScope>;
	recovering: Set<string>;
	hearing: ReturnType<typeof createAgendaHearing>;
	idleWaiters: Set<() => void>;
	on(): boolean;
	busy(c: AgendaScope): boolean;
	arm(c: AgendaScope): void;
	schedule(): void;
	/** Starts the records writer's pass (the main conversation is free again after it called one off). */
	records(c: AgendaScope): void;
	foreground(): boolean;
}) {
	if (
		ctx.state.goalStep &&
		(ctx.state.goalStep.scope.id !== ctx.state.activeId ||
			ctx.busy(ctx.state.goalStep.scope))
	)
		ctx.state.goalStep.controller.abort();
	// A reading that ended: its words are said now, before anything is planned.
	let heard = false;
	for (const c of ctx.convs.values()) heard = ctx.hearing.check(c) || heard;
	for (const c of ctx.convs.values()) {
		// A foreground inference also takes priority on providers without local slot preemption.
		// Leave the pass that only follows an outstanding request while busy alone.
		if (ctx.foreground()) {
			if (!c.triedWhileBusy) c.controller?.abort();
			c.recordsRun?.controller.abort();
		}
		const wasBusy = c.busy;
		c.busy =
			ctx.busy(c) ||
			c.id !== ctx.state.activeId ||
			!ctx.on() ||
			ctx.recovering.has(c.id);
		ctx.arm(c);
		if (wasBusy !== c.busy && (c.thinking.running || c.thinking.note?.pending))
			c.thoughtsChanged();
		if (c.recordsOwed && !c.recordsRun && !ctx.foreground()) ctx.records(c);
	}
	for (const look of ctx.idleWaiters) look();
	// What was said is saved, and the plan of it is due.
	if (heard) ctx.schedule();
}

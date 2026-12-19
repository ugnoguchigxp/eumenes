import { expect, test } from "bun:test";
import { classifyInterruptedWork } from "./restart-classification";

test("cancelled, forgotten, expired, or revoked work is always terminal and never auto-resent", () => {
	for (const flag of [
		"cancelled",
		"forgotten",
		"expired",
		"authorityRevoked",
	] as const) {
		for (const kind of [
			"queued_job",
			"timer",
			"schedule",
			"readonly_research",
			"external_runner",
			"external_mutation",
			"foreground_dialogue",
			"voice_turn",
		] as const) {
			const result = classifyInterruptedWork({
				kind,
				started: true,
				executionId: "exec-1",
				intentRecorded: true,
				[flag]: true,
			});
			expect(result.disposition).toBe("interrupted_terminal");
			expect(result.allowAutoResend).toBe(false);
		}
	}
});

test("foreground dialogue and voice turns terminate cleanly across restart", () => {
	for (const kind of ["foreground_dialogue", "voice_turn"] as const) {
		expect(classifyInterruptedWork({ kind, started: true })).toEqual({
			disposition: "interrupted_terminal",
			reason: "foreground_turn_interrupted",
			allowAutoResend: false,
			requiresWorkspaceGuard: false,
		});
	}
});

test("external mutations with uncertain outcome require human confirmation and hold workspace guard", () => {
	for (const input of [
		{ kind: "external_mutation" as const, started: true },
		{
			kind: "external_mutation" as const,
			started: false,
			intentRecorded: true,
		},
	]) {
		const result = classifyInterruptedWork(input);
		expect(result.disposition).toBe("human_confirm");
		expect(result.allowAutoResend).toBe(false);
		expect(result.requiresWorkspaceGuard).toBe(true);
	}
});

test("external runners reverify when executionId is saved, confirm when launch intent is ambiguous", () => {
	expect(
		classifyInterruptedWork({
			kind: "external_runner",
			started: true,
			executionId: "exec-123",
		}),
	).toEqual({
		disposition: "external_reverify",
		reason: "runner_execution_saved",
		allowAutoResend: false,
		requiresWorkspaceGuard: true,
	});
	expect(
		classifyInterruptedWork({
			kind: "external_runner",
			started: false,
			intentRecorded: true,
		}),
	).toEqual({
		disposition: "human_confirm",
		reason: "runner_launch_outcome_unknown",
		allowAutoResend: false,
		requiresWorkspaceGuard: true,
	});
	expect(
		classifyInterruptedWork({ kind: "external_runner", started: false })
			.disposition,
	).toBe("auto_resumable");
});

test("durable queue items and readonly research follow safe auto-resume/reverify rules", () => {
	for (const kind of ["queued_job", "timer", "schedule"] as const) {
		expect(classifyInterruptedWork({ kind, started: false }).disposition).toBe(
			"auto_resumable",
		);
	}
	expect(
		classifyInterruptedWork({
			kind: "readonly_research",
			started: true,
			executionId: "res-1",
		}),
	).toEqual({
		disposition: "external_reverify",
		reason: "research_execution_saved",
		allowAutoResend: false,
		requiresWorkspaceGuard: false,
	});
	expect(
		classifyInterruptedWork({ kind: "readonly_research", started: true })
			.disposition,
	).toBe("auto_resumable");
});

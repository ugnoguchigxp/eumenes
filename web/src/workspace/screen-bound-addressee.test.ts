import { expect, test } from "vitest";
import type { SpecialistSession } from "../../../api/domains/dialogue/contracts";
import { addresseeLabel, addresseeOf } from "./screen-bound-addressee";

const STUDIO = "artifact:parametric3d.workspace@2";
const OTHER = "artifact:timers@1";
const entries = [
	{
		artifactRevisionId: STUDIO,
		screenBound: true as const,
		title: "3Dモデリング担当",
		launcher: { label: "3Dモデリング" },
	},
	{ artifactRevisionId: OTHER, title: "タイマー", launcher: undefined },
] as Parameters<typeof addresseeOf>[0];
const session = (
	state: SpecialistSession["state"],
	artifactRevisionId = STUDIO,
) =>
	({
		id: "s1",
		epoch: 3,
		state,
		artifactRevisionId,
		title: "台座",
	}) as SpecialistSession;
const studioTab = { kind: "toolchain", id: "t1", artifactRevisionId: STUDIO };
const otherTab = { kind: "toolchain", id: "t2", artifactRevisionId: OTHER };
const ready = () => "ready";
const loading = () => "loading";

test("on the bound screen, once ready, the screen is the addressee", () => {
	expect(addresseeOf(entries, studioTab, null, ready)).toEqual({
		screen: STUDIO,
	});
	expect(addresseeOf(entries, studioTab, session("active"), ready)).toEqual({
		screen: STUDIO,
	});
});

test("a bound screen still loading falls back to the session as before", () => {
	expect(addresseeOf(entries, studioTab, session("active"), loading)).toEqual({
		sessionId: "s1",
		epoch: 3,
	});
	expect(addresseeOf(entries, studioTab, null, loading)).toEqual({
		sessionId: null,
		epoch: null,
	});
});

test("away from its screen an active bound session waits: the main agent listens", () => {
	expect(addresseeOf(entries, otherTab, session("active"), ready)).toEqual({
		sessionId: null,
		epoch: null,
	});
	expect(addresseeOf(entries, null, session("active"), ready)).toEqual({
		sessionId: null,
		epoch: null,
	});
});

test("an unbound session keeps the old addressee", () => {
	expect(addresseeOf(entries, null, session("active", OTHER), ready)).toEqual({
		sessionId: "s1",
		epoch: 3,
	});
});

test("the label on a bound screen is the same agent at that work", () => {
	expect(addresseeLabel(entries, studioTab, null, "ルリ")).toEqual({
		kind: "specialist",
		label: "ルリ（3Dモデリング）",
	});
	expect(addresseeLabel(entries, studioTab, session("active"), "")).toEqual({
		kind: "specialist",
		label: "Eumenes（台座）",
	});
});

test("off the screen a bound session shows as waiting; an unbound active one as the specialist", () => {
	expect(addresseeLabel(entries, otherTab, session("active"), "ルリ")).toEqual({
		kind: "normal",
		label: "通常",
		suspended: "台座",
	});
	expect(
		addresseeLabel(entries, null, session("active", OTHER), "ルリ"),
	).toEqual({ kind: "specialist", label: "台座" });
	expect(addresseeLabel(entries, null, session("ended"), "ルリ")).toEqual({
		kind: "normal",
		label: "通常",
		suspended: null,
	});
});

import { fixedInput } from "./input";
import type { AgencySettings, HostPersona } from "./host-types";

/**
 * The settings that define a checkpoint's identity. Keep the exact pre-initiative
 * shape so switching a stage neither revokes ordinary promises nor clears a pause.
 * The live host and its unsaved decisions additionally depend on the stage below.
 *
 * - `agency.thinkResourceId`: the connection of the agenda's own calls (the scope and the goal steps).
 * - `agency.speechIntervalSec`: how soon the agent may speak again (given to the agent when its scope is made).
 * - `agency.interests`: the standing interests in the agent's persona and in the reply's system.
 * - `agency.emotion`: whether a reply and a line carry a feeling.
 * - `agency.actions.enabled`: whether the agenda may start work (shown in the status, and the dialogue's budget).
 * - `general.agentName`, `general.userName`, `general.persona`: the agent's voice.
 * `agency.debugMode`, `agency.actions.maxConcurrent/dailyLimit` and every
 * other section (the thinking level, the voice, the screen, connections, the router, the world) are read by other
 * parts at the time they are used, never captured here.
 */
export function agendaSettings(settings: {
	agency: AgencySettings;
	general: HostPersona;
}) {
	const { agency, general } = settings;
	return {
		thinkResourceId: agency.thinkResourceId ?? null,
		speechIntervalSec: agency.speechIntervalSec ?? null,
		interests: agency.interests,
		emotion: agency.emotion,
		actionsEnabled: agency.actions?.enabled ?? true,
		agentName: general.agentName,
		userName: general.userName,
		persona: general.persona,
	};
}

export const agendaRecordKey = (
	settings: Parameters<typeof agendaSettings>[0],
) => fixedInput(agendaSettings(settings)).sources[0]!;

/** Rebuild optional ports and invalidate unsaved decisions on every stage change. */
export function agendaSettingsKey(
	settings: Parameters<typeof agendaSettings>[0],
) {
	const { initiative } = settings.agency;
	return initiative
		? fixedInput({ ...agendaSettings(settings), initiative }).sources[0]!
		: agendaRecordKey(settings);
}

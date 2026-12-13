import {
	agentInference,
	cancellablePlanningInference,
	decisionInference,
	type AgentInference,
	type DecisionInference,
} from "../../domains/inference";

export type ToolchainInference = AgentInference & DecisionInference;

/** Each adapter receives its own subset of the service assembled by the host. */
export function toolchainInference(source: ToolchainInference) {
	return {
		app: { inference: cancellablePlanningInference(source) },
		decision: { inference: decisionInference(source) },
		runtime: agentInference(source),
	};
}

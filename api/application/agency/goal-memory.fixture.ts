/**
 * A `memory` call that operates the registered goals (`kind: goal` with a `goal` operation), as the reply's model
 * writes it: every change carries the user's own words of the turn as its quote; reading the slots carries none.
 */
export const goalMemory = (goal: Record<string, unknown>, quote?: string) => ({
	name: "memory",
	args: {
		operation: "request",
		kind: "goal",
		what: "登録目標",
		...(quote ? { quote } : {}),
		goal,
	},
});

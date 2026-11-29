/**
 * A `delegate` call that operates work already handed over (the agent's `assignments`), as the reply's model writes
 * it: the item's id and what to do to it, with the user's answer, the changed conditions or the words that call it
 * off as the request.
 */
export const assignmentCall = (
	id: string,
	action: "answer" | "amend" | "cancel",
	text = "やめてください",
) => ({
	name: "delegate",
	arguments: {
		toolchain: "assigned",
		request: text,
		assignment: { id, action },
	},
});

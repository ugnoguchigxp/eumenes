/** A single operation selected before composing a conversation reply. */
export type ConversationOperation =
	| { action: "record_goal"; what: string; detail?: string }
	| {
			action: "goal_register";
			desiredState: string;
			quote: string;
			slot?: number;
			priority?: number;
	  }
	| { action: "note_read" | "note_show"; id: string }
	| { action: "quiet_speech" };

export type ConversationOperationContext = {
	quietSpeech?: boolean;
	goalRegistration: boolean;
	notes: readonly {
		id: string;
		title: string;
		summary: string;
		madeMinutesAgo: number;
	}[];
};

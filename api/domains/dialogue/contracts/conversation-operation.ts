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
	| { action: "quiet_speech" }
	| {
			action: "development_update";
			id: string;
			change: "confirm" | "hold" | "revise" | "continue";
			assignee?: string;
	  };

export type ConversationOperationContext = {
	quietSpeech?: boolean;
	development?: readonly {
		id: string;
		project: string;
		request: string;
		work: string;
		assignees?: readonly { id: string; title: string }[];
		review?: { criterion: string; state: "pending" | "held" };
	}[];
	goalRegistration: boolean;
	notes: readonly {
		id: string;
		title: string;
		summary: string;
		madeMinutesAgo: number;
	}[];
};

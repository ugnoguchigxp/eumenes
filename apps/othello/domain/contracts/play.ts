import { z } from "zod";

/** The arguments of the Othello move the conversation makes for the user: the cell and the board revision it saw. */
export const othelloPlay = z
	.object({
		cell: z
			.string()
			.regex(/^[a-h][1-8]$/)
			.describe(
				"利用者の石を置くマス。列a–h（左から）と行1–8（上から）で書く（例: d3）。盤面の「置ける場所」から選ぶ。",
			),
		revision: z
			.number()
			.int()
			.min(0)
			.max(999_999_999)
			.describe(
				"見ている盤面の版（「オセロの盤面（… 版N。」のN）。盤面を受け取っていなければ0を書き、返った最新の盤面で利用者に確かめる。",
			),
	})
	.strict();

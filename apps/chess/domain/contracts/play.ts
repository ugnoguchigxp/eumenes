import { z } from "zod";

/** The arguments of the chess move the conversation makes for the user: the move and the board revision it saw. */
export const chessPlay = z
	.object({
		move: z
			.string()
			.min(2)
			.max(10)
			.describe(
				"利用者の手。盤面の「指せる手」にある書き方で書く。標準記法（例: e4、Nf3、O-O、exd5、e8=Q）か、uci（例: e2e4、g1f3）のどちらでもよい。",
			),
		revision: z
			.number()
			.int()
			.min(0)
			.max(999_999_999)
			.describe(
				"見ている盤面の版（「チェスの盤面（… 版N。」のN）。盤面を受け取っていなければ0を書き、返った最新の盤面で利用者に確かめる。",
			),
	})
	.strict();

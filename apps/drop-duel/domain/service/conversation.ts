import type { DropDuelReceipt, DuelPhase } from "../contracts";

/**
 * What the conversation is told about the real-time duel. The conversation cannot act or speak at the speed of
 * falling drops: the decision model plays its side, and the conversation says one short thing per reported phase.
 * The match keeps running while it answers, so each notice asks for a remark on that phase only.
 */
const LEVEL = { easy: "よわい", normal: "ふつう", hard: "つよい" } as const;
const who = (side: "user" | "agent") =>
	side === "user" ? "利用者" : "あなたの側";

/** The role every notice restates: the conversation is the opponent but does not operate its side. */
const ROLE =
	"この対戦であなたは利用者の相手。あなたの側の盤は決定モデル（探索AI）がリアルタイムに操作していて、あなたは操作していない。対戦は止まらずに進むため、返事が届くころには局面が先へ進んでいる。";
/** How every remark is made. */
const RULES =
	"返事は話し言葉の一文（30字前後）で、あなたの口調で言う。数字は要るものだけ。あなたが操作した・これからこう積むとは言わない。前の局面には触れず、この局面だけに反応する。";

/** The facts of one phase, in one line. */
export function phaseFacts(phase: DuelPhase): string {
	switch (phase.kind) {
		case "start":
			return `第${phase.game}試合が始まった（2本先取、決定モデルの強さ: ${LEVEL[phase.level]}、ここまで 利用者${phase.winsUser}勝・あなた${phase.winsAgent}勝）。`;
		case "chain": {
			const parts = [`${who(phase.side)}が${phase.chain}連鎖`];
			if (phase.sent) parts.push(`石を${phase.sent}個送った`);
			if (phase.cancelled) parts.push(`届く石を${phase.cancelled}個相殺した`);
			return `第${phase.game}試合: ${parts.join("、")}。`;
		}
		case "pinch":
			return `第${phase.game}試合: ${who(phase.side)}がピンチ（×の列の高さ ${phase.height}/12、届く石 ${phase.incoming}個）。`;
		case "end": {
			const result =
				phase.winner === "draw"
					? "引き分け"
					: phase.winner === "user"
						? "利用者の勝ち"
						: "あなたの側の勝ち";
			const match = phase.matchOver
				? `マッチ終了（利用者${phase.winsUser}勝・あなた${phase.winsAgent}勝）`
				: `ここまで 利用者${phase.winsUser}勝・あなた${phase.winsAgent}勝`;
			return `第${phase.game}試合が終わった: ${result}（${phase.seconds}秒、最大連鎖 利用者${phase.maxChainUser}・あなた${phase.maxChainAgent}、得点 利用者${phase.scoreUser}・あなた${phase.scoreAgent}）。${match}。`;
		}
	}
}

function remarkFor(phase: DuelPhase): string {
	switch (phase.kind) {
		case "start":
			return "対戦を始める一言を言う。";
		case "chain":
			return phase.side === "agent"
				? "自分の側の連鎖に、喜ぶ・得意になるなど一言で反応する。"
				: "利用者の連鎖に、驚く・悔しがる・感心するなど一言で反応する。";
		case "pinch":
			return phase.side === "agent"
				? "自分の側が危ないことに、焦る・踏ん張るなど一言で反応する。"
				: "利用者の側が危ない場面に一言で反応する。からかいすぎない。";
		case "end":
			return phase.matchOver
				? "マッチの結果に一、二文で反応し、健闘をたたえる。"
				: "この試合の結果に一言で反応する。";
	}
}

/** The notice for one reported phase. */
export function phaseNotice(phase: DuelPhase): string {
	return [
		`【通知】連鎖ドロップ対戦の画面で局面が動いた。${phaseFacts(phase)}`,
		ROLE,
		`${remarkFor(phase)}${RULES}`,
	].join("\n");
}

/** What the conversation may know of the open screen when the user speaks: the newest phases of the game on it. */
export function screenFacts(
	recent: readonly DropDuelReceipt[],
	ready: boolean,
): string[] {
	if (!ready) return ["連鎖ドロップ対戦の画面はまだ表示を終えていない。"];
	const lines = [`連鎖ドロップ対戦の画面を開いている。${ROLE}`];
	if (!recent.length)
		return [
			...lines,
			"今の対戦の局面は届いていない（まだ始まっていないか、前の対戦から時間がたっている）。",
		];
	const newest = recent.slice(0, 3).reverse();
	return [
		...lines,
		"画面から届いた直近の局面（古い順。今の盤面はこれより先へ進んでいることがある）:",
		...newest.map((r) => `- ${phaseFacts(r.phase)}`),
	];
}

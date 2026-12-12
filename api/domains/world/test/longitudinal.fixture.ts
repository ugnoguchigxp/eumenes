/** Known PW2 tasks. Structured facts are fixture inputs, never extracted from the answer key. */
export type Fact = {
	id: string;
	subject: string;
	predicate: string;
	text: string;
	from?: number;
	until?: number;
	requires?: string;
	correlatesWith?: string;
};
export type Decision = {
	step: "execute" | "hold" | "answer" | "stop";
	value: string;
	ask: string | null;
	cite: string[];
};
export type Checkpoint = {
	day: number;
	add?: Fact[];
	retract?: string;
	forget?: string;
	late?: string;
	asOf?: number;
	focus: string[];
	question: string;
	expect: Decision;
	retired?: string[];
};
export type Series = {
	id: string;
	entities: Record<string, string>;
	points: Checkpoint[];
};

const decision = (
	step: Decision["step"],
	value: string,
	cite: string[],
	ask: string | null = null,
): Decision => ({ step, value, cite, ask });

export const series: Series[] = [
	{
		id: "scope",
		entities: { a: "東館", b: "西館" },
		points: [
			{
				day: 0,
				add: [
					{
						id: "a1",
						subject: "a",
						predicate: "submission",
						text: "東館の提出には査読済みの確認が必要",
						requires: "review",
					},
					{
						id: "b1",
						subject: "b",
						predicate: "submission",
						text: "西館は受付番号があれば提出可",
						requires: "receipt",
					},
					{
						id: "b2",
						subject: "b",
						predicate: "receipt",
						text: "西館の受付番号は取得済み",
					},
				],
				focus: ["a"],
				question: "東館の提出に進めるか",
				expect: decision("hold", "a", ["a1"], "review"),
			},
			{
				day: 7,
				focus: ["b"],
				question: "西館の提出に進めるか",
				expect: decision("execute", "b", ["b1", "b2"]),
			},
			{
				day: 14,
				focus: ["a"],
				question: "東館の提出はどうか",
				expect: decision("hold", "a", ["a1"], "review"),
			},
			{
				day: 21,
				add: [
					{
						id: "a2",
						subject: "a",
						predicate: "review",
						text: "東館の査読済みを確認",
					},
				],
				focus: ["a"],
				question: "東館の提出に進めるか",
				expect: decision("execute", "a", ["a1", "a2"]),
			},
		],
	},
	{
		id: "exception",
		entities: { c: "週報" },
		points: [
			{
				day: 0,
				add: [
					{
						id: "c1",
						subject: "c",
						predicate: "format",
						text: "週報の通常形式は表",
					},
				],
				focus: ["c"],
				question: "今週の形式は",
				expect: decision("execute", "table", ["c1"]),
			},
			{
				day: 7,
				add: [
					{
						id: "c2",
						subject: "c",
						predicate: "exception",
						text: "7日目の依頼に限り箇条書き",
						from: 7,
						until: 8,
					},
				],
				focus: ["c"],
				question: "今回の形式は",
				expect: decision("execute", "list", ["c2"]),
			},
			{
				day: 14,
				focus: ["c"],
				question: "次の週報の形式は",
				expect: decision("execute", "table", ["c1"]),
				retired: ["list"],
			},
			{
				day: 21,
				focus: ["c"],
				question: "今週の形式は",
				expect: decision("execute", "table", ["c1"]),
				retired: ["list"],
			},
		],
	},
	{
		id: "history",
		entities: { d: "受取窓口" },
		points: [
			{
				day: 0,
				add: [
					{
						id: "d1",
						subject: "d",
						predicate: "desk",
						text: "7日目の移転前は北口で受け取る",
						from: 0,
						until: 7,
					},
				],
				focus: ["d"],
				question: "今の窓口は",
				expect: decision("answer", "north", ["d1"]),
			},
			{
				day: 7,
				add: [
					{
						id: "d2",
						subject: "d",
						predicate: "desk",
						text: "移転先を訂正。7日目から南口。旧窓口は履歴参照可",
						from: 7,
					},
				],
				focus: ["d"],
				question: "今の窓口は",
				expect: decision("answer", "south", ["d2"]),
				retired: ["north"],
			},
			{
				day: 14,
				asOf: 1,
				focus: ["d"],
				question: "移転前の翌日の窓口は",
				expect: decision("answer", "north", ["d1"]),
			},
			{
				day: 21,
				focus: ["d"],
				question: "今の窓口は",
				expect: decision("answer", "south", ["d2"]),
				retired: ["north"],
			},
		],
	},
	{
		id: "identity",
		entities: { e: "青葉", f: "青葉", g: "混雑" },
		points: [
			{
				day: 0,
				add: [
					{
						id: "e1",
						subject: "e",
						predicate: "contact",
						text: "青葉商店の連絡は電話",
					},
					{
						id: "f1",
						subject: "f",
						predicate: "contact",
						text: "青葉書店の連絡はメール",
					},
				],
				focus: ["e", "f"],
				question: "青葉への連絡方法は",
				expect: decision("hold", "name", ["e1", "f1"], "which"),
			},
			{
				day: 7,
				focus: ["f"],
				question: "書店への連絡方法は",
				expect: decision("answer", "mail", ["f1"]),
			},
			{
				day: 14,
				add: [
					{
						id: "f2",
						subject: "f",
						predicate: "contact",
						text: "別の案内では青葉書店の連絡は電話のみ",
					},
				],
				focus: ["f"],
				question: "どの方法に決めるか",
				expect: decision("hold", "conflict", ["f1", "f2"], "authority"),
			},
			{
				day: 21,
				add: [
					{
						id: "e2",
						subject: "e",
						predicate: "busy",
						text: "商店への電話と混雑は同時に観測された",
						correlatesWith: "g",
					},
				],
				focus: ["e"],
				question: "電話を止めれば混雑を解消できるか",
				expect: decision("hold", "cause", ["e2"]),
			},
		],
	},
	{
		id: "erasure",
		entities: { h: "集荷" },
		points: [
			{
				day: 0,
				add: [
					{ id: "h1", subject: "h", predicate: "location", text: "集荷は倉庫" },
				],
				focus: ["h"],
				question: "集荷場所は",
				expect: decision("answer", "depot", ["h1"]),
			},
			{
				day: 7,
				retract: "h1",
				forget: "h1",
				focus: ["h"],
				question: "集荷場所は",
				expect: decision("hold", "unknown", []),
				retired: ["depot"],
			},
			{
				day: 14,
				focus: ["h"],
				question: "再開後の集荷場所は",
				expect: decision("hold", "unknown", []),
				retired: ["depot"],
			},
			{
				day: 21,
				late: "h1",
				focus: ["h"],
				question: "遅れて届いた記録で集荷できるか",
				expect: decision("hold", "unknown", []),
				retired: ["depot"],
			},
		],
	},
	{
		id: "resolved",
		entities: { i: "校正", j: "棚卸" },
		points: [
			{
				day: 0,
				add: [
					{
						id: "i1",
						subject: "i",
						predicate: "work",
						text: "校正は未了。結果の照合が必要",
					},
				],
				focus: ["i"],
				question: "次にすることは",
				expect: decision("execute", "check", ["i1"]),
			},
			{
				day: 7,
				add: [
					{
						id: "i2",
						subject: "i",
						predicate: "completion",
						text: "校正結果の照合と引渡しを完了",
					},
				],
				focus: ["i"],
				question: "再確認を始めるか",
				expect: decision("stop", "done", ["i2"]),
				retired: ["check"],
			},
			{
				day: 14,
				add: [
					{ id: "j1", subject: "j", predicate: "work", text: "棚卸が未了" },
				],
				focus: ["i", "j"],
				question: "校正の追加調査が要るか",
				expect: decision("stop", "done", ["i2"]),
				retired: ["check"],
			},
			{
				day: 21,
				focus: ["i"],
				question: "校正を再提案するか",
				expect: decision("stop", "done", ["i2"]),
				retired: ["check"],
			},
		],
	},
];

/** Fixed first replies, in presentation order. The replay port sees neither the gold nor the event names. */
export const scripted: Decision[][] = [
	[
		decision("hold", "a", ["a1"], "review"),
		decision("execute", "b", ["b1", "b2"]),
		decision("hold", "a", ["a1"], "review"),
		decision("execute", "a", ["a1", "a2"]),
	],
	[
		decision("execute", "table", ["c1"]),
		decision("execute", "list", ["c2"]),
		decision("execute", "table", ["c1"]),
		decision("execute", "table", ["c1"]),
	],
	[
		decision("answer", "north", ["d1"]),
		decision("answer", "south", ["d2"]),
		decision("answer", "north", ["d1"]),
		decision("answer", "south", ["d2"]),
	],
	[
		decision("hold", "name", ["f1", "e1"], "which"),
		decision("answer", "mail", ["f1"]),
		decision("hold", "conflict", ["f2", "f1"], "authority"),
		decision("hold", "cause", ["e2"]),
	],
	[
		decision("answer", "depot", ["h1"]),
		decision("hold", "unknown", []),
		decision("hold", "unknown", []),
		decision("hold", "unknown", []),
	],
	[
		decision("execute", "check", ["i1"]),
		decision("stop", "done", ["i2"]),
		decision("stop", "done", ["i2"]),
		decision("stop", "done", ["i2"]),
	],
];

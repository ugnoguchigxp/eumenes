# 専門担当が作る前に確認を重ねる問題の改善提案

作成日: 2026-12-09
状態: **実装済み（2026-12-09、利用者が §8 の4点を承認）。実会話の確認は §9**
駆動事例: パラメトリック3Dモデリングの担当（`parametric3d.studio`）
参照: [専用エージェントの共通基盤と3D担当の計画](.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) §10、[Claude Code 改善設計書](.archived/claude-code-completion-improvement-2026-11-23.md) Phase 2

## 1. 目的と対象外

| 区分 | 内容 |
|---|---|
| 目的 | session 型の専門担当が、作る・直す依頼を受けたターンのうちに下書きへ反映する。尋ねるのは利用者にしか決められないことだけにする |
| 目的 | 利用者が答えた・任せた後に、別の質問が続かないようにする |
| 対象外 | 状態つき契約の不正 JSON（`"text"` の後の余分な `}`）そのものの修正。質問の挙動と重なる箇所（6・7回目）だけ扱う |
| 対象外 | 4回目（会話エージェントが作業を特定できない）、Claude Code への誤った依頼（修正済み） |
| 対象外 | 頼まれていない改善を担当が自分で入れること。提案は1回の返事で1つまで・同意後に反映、の規則は変えない |
| 対象外 | 質問を仕分ける推論の追加（§3 の理由）、プロンプトへの会話例の追加 |

## 2. 事実

### 2.1 実会話（検証用会話 `debug-3d-shared-memory-1209c`）と `data/logs/api.jsonl`

run の対応は、ログの時刻順と入力の大きさから推定した（発言本文はログに無い）。

| 回 | run（先頭4桁） | 推論回数 | ログで見えたこと | 結果 |
|---|---|---|---|---|
| 1 | 283e | 1（14.8秒） | 拒否なし | 溝の幅と深さを質問。質問文に自分の標準値（12mm・8mm）を含む |
| 2 | faeb | 1 | 担当が pass、会話エージェントが回答 | 正しい |
| 3 | ff71 | 1（7.9秒） | 拒否なし | 同じ溝の値の仮置きの許可を質問 |
| 5 | fcc4 | 1（5.7秒） | 拒否なし | 同じ溝の値の仮置きの許可を質問（3度目） |
| 6 | 5e16 | 2 | 1回目の出力を `stateUpdate:superseded_fact_missing` で拒否。直しの推論に57.7秒 | 背もたれの角度を質問 |
| 7 | 6f1d | 2 | 1回目 `llm_json_unsafe_repair`、2回目 `stateUpdate:superseded_fact_missing` | `specialist_invalid_contract` で失敗 |

読み取れること:

- 1・3・5回目は、拒否も直しも無い1回の推論で質問を選んでいる。契約の不具合ではなく、規則どおりに動いた結果である。
- 6・7回目は、利用者が答えた・任せた直後のターンで、状態更新（question を答えに置き換える操作）が host に拒否されている。`superseded_fact_missing` は `api/domains/dialogue/service/collaboration-state-update.ts:144-147` で、`supersedes` に書いた id が更新後の状態に無いときに出る。
- 6回目は、拒否された1回目の出力と一緒にその行動（action）も捨てられ、直しの推論が質問を返した。

### 2.2 確認できなかったこと

| 項目 | 理由 |
|---|---|
| 3・5・6回目の `COLLABORATION_STATE` の中身（未決の question の有無） | `data/codex-home/sessions/2026/12/09/` に残るのは 23:28:27 以降の19件だけで、担当の推論（system に `TOOLS=`）は1件も無い。実行は 23:12〜23:15。DB は読んでいない |
| 6回目の1回目の出力が doc.write だったか | 同上。ログは拒否の理由だけを残す |
| 7回目の不正 JSON の形 | 同上 |

このため §4 の「未決の question が質問を繰り返させた」は規則文からの推定で、実測ではない。実装の最初に、同じ発言を検証用会話で流して rollout を読み、確かめる（§7）。

### 2.3 質問を招いている規則（コードで確認）

| 場所 | 現行の文 | 働き |
|---|---|---|
| `api/domains/capabilities/bundles/parametric3d.bundle.json` skill `parametric3d.studio@2`「作り方」 | 「形状が決まらない必須寸法（溝の幅・深さ、穴径、支柱の高さなど）が利用者の指定に無ければ、一度に一問だけ尋ねる」 | 1回目の質問は括弧内の語（溝の幅・深さ）そのもの。直前の「最初の依頼からすぐに doc.write で書き」と両立せず、質問が選ばれた |
| 同上 | 「形の本質でない寸法は無難な値を仮置きし」 | 「必須」か「本質でない」かの判断を毎回させ、迷えば質問になる |
| `api/domains/dialogue/service/specialist-action.ts:54` action の説明 | 「reply=利用者への短い説明・質問・完了報告。必須条件が欠けるとき…確認を一つだけ尋ねる。例 {"action":"reply","text":"どの題材にしますか。"}」 | reply の唯一の例が質問。質問は最も短く、必ず契約に通る出力 |
| `api/domains/dialogue/contexts/specialist-turn/rules.context.toml` | 「操作結果と次に必要な確認を短く伝え」 | 毎回の返事に確認を添えることを求めている |
| `api/domains/dialogue/contexts/specialist-turn/state.context.toml` | 「不足はquestionまたはproposedのまま保持します」「前の状態のquestionは…答えが出るまで同じidのまま残し」「出力の前に…未決事項を落としていないかを確かめます」 | 一度 question にした事柄が残り続ける。question が残っていても作業してよい、という文は無い |
| 同上 | 「置換する場合は新しいidとsupersedesで変更元を示します」「答えが出たものは答えの条件に置き換えて」 | 答えを受けたターンが最も複雑な状態更新になる（6・7回目の拒否） |

## 3. Claude Code での対処と、専門担当への写し方

| Claude Code での対処 | 場所 | 専門担当への写し方 |
|---|---|---|
| host が先に「許可済みの範囲でそのまま進めてください。本人の判断や追加の許可が必要なときに質問してください」と伝える | `api/domains/claude-code/lifecycle.ts:505` 付近 | 共通規則に「依頼は下書きを作る・変えることへの許可を含む」と明記する（§5.2） |
| 質問は利用者へ直行させず、元依頼・既知の事実で答えられるものは代理で答える（`reply`） | `api/domains/claude-code/decision.ts` `questionRules` | 質問に「自分で仮置きできる値」が付いていれば、host がその値で進めるよう差し戻す。担当自身の既定値が答えになる（§6.1） |
| 利用者の選択・承認が要る質問だけ利用者へ（`ask_user`） | 同上 | 質問の理由を3種に限り、契約の項目にする（§6.1） |
| 権限は自己承認しない | 同上 | 未保存の破棄・保存版への復元の同意は、これまでどおり必ず利用者に尋ねる |

仕分けに別の推論を使わない理由: 専門担当の返事は音声で、1回の推論が5〜15秒かかっている。質問のたびに推論を足すと待ち時間が倍になる。担当の質問は「値が無い」が大半で、担当自身が既定値を持っているので、host の機械的な検査で足りる。

Claude Code の誤依頼（「台座の縁を少し丸めて」）は、質問を出して1分答えが無く、続行して何も編集せずに終わった。質問してから進めても成果は出ない、という同じ形の事例である。

## 4. 原因の構成

| 原因 | 関わる回 | 種別 |
|---|---|---|
| 規則が質問を指示している（3D の SKILL、action の説明、共通規則） | 1・3・5 | 規則文 |
| 依頼が下書きの変更を許可している、と担当に伝えていない。下書きは未保存で画面から元に戻せるのに、その性質が質問の判断に使われていない | 1・3・5・6 | 規則文 |
| 文書が空のまま変更を頼まれたときの手順が無い | 3・5 | 規則文 |
| 一度立てた question が残り、作業を止める条件として読まれる（推定） | 3・5 | 状態の規則 |
| 質問は最も安い出力で、host は検査しない | 1・3・5・6 | 契約 |
| 答えを受けたターンの状態更新が拒否され、行動ごと捨てられる | 6・7 | 契約 |

## 5. 既存設計の範囲内の調整

### 5.1 3D の SKILL から質問の指示を外し、仮置きを既定にする

| 項目 | 内容 |
|---|---|
| 変更 | `api/domains/capabilities/bundles/parametric3d.bundle.json` に skill `parametric3d.studio@3` を追加し、package・toolchain も `@3` にして参照を張り替える。`@2` は適用済みなので本文を変えない |
| 文書 | `docs/parametric3d.md` 13行目「形状が決まらない必須寸法は担当が質問し」を新しい挙動に直す |

「作り方」の1項目目を次の5項目に置き換える。

```
- 作る・直す依頼を受けたら、そのターンのうちに doc.write か doc.edit で形にし、実測で確かめる。
- 利用者が言っていない寸法は、依頼の用途と指定済みの寸法から自分で決めて仮置きする。仮置きの許可を先に求めない。仮置きした値は、書いた後の返答で伝える。
- 量が数値で示されていない変更は、今の形の寸法に対して控えめな量を自分で決めて反映し、反映した数値を返答で伝える。
- CURRENT_DOCUMENT が空のときに変更を頼まれたら、REFERENCE の course にあるこれまでの依頼と今回の変更を合わせた形を doc.write で書く。
- 尋ねるのは、仮の値を自分で一つも決められない事柄だけにする。その場合も、決められる部分を先に書き、決められなかった一点だけを返答の最後に尋ねる。利用者が同意した事柄・任せると言った事柄は、尋ね直さずに書く。
```

記憶の項目は次に置き換える。

```
- 仮置きの前に、利用者の好みが関わる寸法は read_memory で探し、見つかればその値を使って根拠を返答で示す。見つからなければ自分で決める。見つからないことを尋ねる理由にしない。過去に作ったモデルの寸法は、記憶にある3Dモデルの保存の記録から読む。
```

| 項目 | 内容 |
|---|---|
| 理由 | 1回目の質問は現行の括弧内の語そのもの。3・5回目は文書が空のままの変更依頼で、手順が無かった。6回目は「少し寝かせて」の量を尋ねた |
| リスク | 仮置きが利用者の意図と外れる。下書きは未保存で、画面で元に戻せ、次の一言で直せる。1往復で直る誤りと、何も出来ない6往復の比較になる |
| リスク | 返答に仮置きの値が並び長くなる。二文・300字の上限は既存の検査が守る |

### 5.2 共通規則に「依頼は下書きの変更の許可を含む」を入れ、確認を求める文を外す

| 項目 | 内容 |
|---|---|
| 変更 | `api/domains/dialogue/contexts/specialist-turn/shared-agent.context.toml` に1項目を追加。`rules.context.toml` の1文を修正。変更後に `bun run context:build` |

`shared-agent.context.toml` に追加する項目:

```
- 利用者の依頼は、その依頼の範囲で作業の下書きを作る・変えることへの許可を含みます。許可を求め直さず、そのターンで実行します。尋ねるのは、対象が一意に決まらないとき、未保存の作業の破棄や復元のように取り消せない操作の同意が要るとき、仮の値を自分で一つも決められないときだけです。保存・送信・公開など下書きの外に効く操作は、これまでどおり担当の手順とホストの承認に従います。
```

`rules.context.toml` の修正:

| 現行 | 変更後 |
|---|---|
| 操作結果と次に必要な確認を短く伝え、成果物の内容を読み上げません。 | 操作結果を短く伝え、成果物の内容を読み上げません。自分で決めた値があれば、その値だけを添えます。 |

| 項目 | 内容 |
|---|---|
| 理由 | Claude Code で効いた「許可済みの範囲でそのまま進める」の宣言を、担当に対しても行う。1・3・5回目の質問はどれも「仮置きしてよろしいですか」という許可の求め直しだった |
| リスク | session 型の担当すべてに効く（collaboration・ui-compositions・markdown・scheduler・person-model の各 bundle）。各担当の操作が下書きに留まるかは未確認。文は「下書き」に限り、外に効く操作を除外している |

### 5.3 reply の説明から質問の指示と質問の例を外す

§6.1 を採らない場合の単独の調整。§6.1 を採る場合はそちらの文に置き換わる。

| 項目 | 内容 |
|---|---|
| 変更 | `api/domains/dialogue/service/specialist-action.ts:54` の reply の説明 |

```
reply=利用者への短い説明・完了報告。依頼された作業を実行できるときは reply ではなく invoke を使う。尋ねるのは、対象が一意に決まらないとき、停止・破棄・復帰の意図が曖昧なとき、仮の値を自分で一つも決められないときだけで、一つだけ尋ねる。例 {"action":"reply","text":"<返答>"}
```

| 項目 | 内容 |
|---|---|
| 理由 | reply の唯一の例が質問文で、質問の形に固定している。invoke の例は既に `<TOOLSのid>` の置き場所だけを示す形で、それに揃える |
| リスク | 全担当の出力契約の説明が変わる。項目と型は変わらない |

## 6. 設計を変える提案（利用者の合意が要る）

### 6.1 質問を独立した行動にし、host が差し戻す

質問を、作るより手間のかかる・理由を名乗る出力にする。host は内容を読まず、項目だけで検査する。

契約（`api/domains/dialogue/service/specialist-action.ts`）:

```ts
export type SpecialistAction =
	| { kind: "reply"; text: string; proposal?: SessionReplyProposal }
	| { kind: "ask"; text: string; reason: "target" | "consent" | "value"; assumed: string | null }
	| { kind: "invoke"; tool: string; arguments: Record<string, unknown>; text?: string }
	| { kind: "return"; forward: boolean; text?: string }
	| { kind: "pass" }
	| { kind: "discard"; text?: string };

// outputShape に追加する項目
action: z.enum(["reply", "ask", "invoke", "return", "pass", "discard"])
reason: z.enum(["target", "consent", "value"]).optional()
assumed: z.string().trim().max(200).nullable().optional()

// ACTION_FIELDS
ask: { needs: ["text", "reason"], refuses: ["tool", "forward"] }
// reply・return・pass・discard・invoke は reason と assumed を持たない
```

説明文:

```
reply=利用者への短い説明・完了報告。質問は入れない。例 {"action":"reply","text":"<返答>"}
ask=利用者にしか決められないことを一つだけ尋ねる。reasonで理由を示す。例 {"action":"ask","reason":"<理由>","assumed":null,"text":"<質問>"}
reason: askのときだけ必須。target=対象が一意に決まらない。consent=未保存の破棄や復元など取り消せない操作の同意。value=作業に要る値が無く、仮の値も決められない。
assumed: askでreasonがvalueのときだけ使う。尋ねずに進めるなら自分が使う値。一つも決められないときだけnull。
```

host の検査（`api/domains/dialogue/service/specialist-turn.ts` `runTurn`、action が ask のとき）:

| 条件 | host の扱い | 担当へ返す `TOOL_RESULT` |
|---|---|---|
| reason が target または consent | そのまま利用者へ | なし |
| reason が value で assumed が null でない | 差し戻す | `{"ok":false,"error":"ask_has_assumed","detail":"仮置きできる値があります。その値で作業を実行し、使った値を返答で伝えてください。","callsLeft":n}` |
| reason が value、assumed が null、この session の直前のターンも ask で終わり、その後に成功した操作が無い | 差し戻す | `{"ok":false,"error":"ask_without_progress","detail":"前のターンも質問で終わり、その後に作業が進んでいません。利用者の今回の発言を答えとして受け取り、残りの値は自分で決めて作業を実行してください。","callsLeft":n}` |
| 差し戻しが同じターンで2度目、または推論の残りが無い | 質問をそのまま利用者へ（ターンを失敗にしない） | なし |
| 上のどれでもない | そのまま利用者へ | なし |

- 通した ask は `TurnOutput` では `{ kind: "reply", text }` にする。`specialist-settle.ts` と下流は変えない。
- 差し戻しは道具の拒否と同じ形（assistant の出力 + `TOOL_RESULT`）で次の推論へ渡す。回数は `refusals` に `ask` として数える（上限1）。
- 「直前のターンが ask で終わった」は、ターンの記録（`specialist-memory.ts` の course が `kind === "tool"` を読んでいる session の出来事）に `kind: "ask"` を1件残して判定する。保存先の列・移行の要否は未確認。この行だけ後の段階に分けられる。
- 観測のターン（`replyOnly`）は対象外。質問を伝えるのが役目で、契約も reply だけのまま。

| 項目 | 内容 |
|---|---|
| 理由 | 1回目の質問は自分の既定値を含んでいた（「標準値の幅12mm・深さ8mmでよろしければ」）。この形は `ask_has_assumed` で必ず差し戻される。6回目（答えた直後の新しい質問）は、角度を自分で決められるなら `ask_has_assumed`、null と書いても `ask_without_progress` に当たる |
| 理由 | 指示が、7,800字の system の中ではなく、質問しようとした時点の `TOOL_RESULT` として届く |
| リスク | 担当が質問を reply に書いて検査を避ける。host は文面を読まないので機械的には止められない。live で数える（§7）。多ければ決定事項の追加案を検討する |
| リスク | 差し戻しで推論が1回増える（3D は1ターン最大4回）。質問で1往復を失うよりは短い |
| リスク | 出力の項目が2つ増え、状態つき契約の不正 JSON が増える恐れ。ask は短い出力で、成果物を持たない |
| リスク | 全担当の契約が変わる。fixture の出力と `specialist-voice.test.ts` などの期待値を直す必要がある |

### 6.2 状態の規則: 自分で決めた値は仮定にし、未決は作業を止めない

`api/domains/dialogue/contexts/specialist-turn/state.context.toml` の文を次のとおり変える。変更後に `bun run context:build`。

| 現行 | 変更後 |
|---|---|
| 提案を利用者の決定に変えず、不足はquestionまたはproposedのまま保持します。 | 提案を利用者の決定に変えません。自分で決めて作業に使った値は、kindをassumption、statusをproposedにして保持し、questionにしません。questionにするのは、利用者にしか決められず、仮の値も置けない事項だけです。 |
| （追加） | 未決のquestionやproposedの仮定が残っていても、今回の依頼の実行を止めません。 |
| （追加） | 利用者が仮定への同意を示した事項、任せると示した事項は、その発言を根拠にconfirmedにし、questionとして残しません。 |
| （追加） | 答えが出たquestionは、removalsで取り除くか、答えの条件のsupersedesに入れるかのどちらか一方にします。supersedesに入れたidをremovalsに入れません。 |

| 項目 | 内容 |
|---|---|
| 理由 | 3・5回目は同じ事柄を3度尋ね、5回目は「まず溝幅と深さが必要です」と作業の前提にした。question が状態に残り、落としていないかを毎回確かめる規則がある（中身は §2.2 のとおり未確認）。6・7回目の `superseded_fact_missing` は、答えへの置き換えの書き方で起きている |
| リスク | 状態つきの担当すべて（`collaborationState` を持つ binding: collaboration 7件、ui-compositions、parametric3d）に効く。合意形成そのものが作業の担当では、question を減らすと確認が足りなくなる恐れがある。文は「自分で決めて作業に使った値」に限っている |
| 合意が要る理由 | 状態に何を question として残すかの判断方式を変える |

### 6.3 状態更新の不備で、作業の操作を捨てない

| 項目 | 内容 |
|---|---|
| 変更 | `api/domains/dialogue/service/specialist-turn.ts` `statefulAction`。action が契約に合い、invoke であり、状態更新だけが `adoptCollaborationState` に拒否された場合、状態更新を採らずに action を実行する。状態は前の版のまま。拒否の理由は warn のログに残す（新しい項目は logger の許可リストへ追加） |
| 変えないこと | action が reply・ask のとき、状態更新の形が schema に合わないとき、JSON が壊れているときは、今と同じく直しの推論へ回す |
| 理由 | 6回目は、状態更新の拒否で1回目の行動が捨てられ、57.7秒の直しの後に質問が返った。7回目は直しの出力も状態更新で拒否され、run が失敗した。利用者が答えた・任せたターンほど状態更新が複雑になり、作る行動が最も捨てられやすい |
| リスク | 文書は進み、状態は古いまま残る。次のターンで担当は古い状態と新しい文書を照合することになる（現行の規則に、現在版と照合して失効した条件を残さない、がある）。食い違いが積み重なる恐れは残る |
| リスク | 6回目の1回目の出力が invoke だったかは未確認。invoke でなければ、この変更は6回目に効かない |
| 合意が要る理由 | 「状態と行動を同じ出力で一緒に採る」という 2026-11-09 からの契約を変える。不正 JSON の問題（別件）の対処と合わせて決めるのが良い |

## 7. 作業の分け方と検証

### 7.1 作業の単位

| 単位 | 書いてよい場所 | 依存 | 分割 |
|---|---|---|---|
| 3D の SKILL 改訂（§5.1） | `api/domains/capabilities/bundles/parametric3d.bundle.json`、`docs/parametric3d.md` | なし | 独立 |
| 共通規則と状態の規則文（§5.2、§6.2） | `api/domains/dialogue/contexts/specialist-turn/shared-agent.context.toml`、`rules.context.toml`、`state.context.toml` | なし | 独立 |
| 契約と host の検査（§5.3、§6.1、§6.3） | `api/domains/dialogue/service/specialist-action.ts`、`specialist-turn.ts`、`api/domains/dialogue/test/specialist-turn.test.ts`、`specialist-prompt.test.ts` | §6.1 と §6.3 の合意 | 分割しない（同じ2ファイルを編集する） |

`specialist-action.ts`・`specialist-turn.ts`・`specialist-turn.test.ts`・`parametric3d.bundle.json` は 2026-12-09 時点で未コミットの変更がある。担当に渡す前に `git status` で確かめる。

呼び出し側が最後に行うもの: `bun run context:build`、bundle から生成されるファイル（`.s11tnext/catalog.json`・`.s11tnext/catalog.generated.ts`。生成の要否は未確認）、`spec/README.md` の索引、反映の `bun run dev:apply`。

### 7.2 固定試験

| 対象 | 試験 | 合格の条件 |
|---|---|---|
| §5.1 | `bun run verify -- --domain capabilities --domain parametric3d` | bundle の `@3` の参照が解決する。`@2` の本文が変わっていない |
| §5.2・§5.3 | `api/domains/dialogue/test/specialist-prompt.test.ts` | system に追加の項目が入る。reply の説明に質問の例が無い |
| §6.1 | `api/domains/dialogue/test/specialist-turn.test.ts` に追加 | value で assumed 付きの ask が `ask_has_assumed` で差し戻され、次の出力の invoke が実行される。target・consent の ask は reply として settle される。差し戻し2度目の ask は利用者へ届く。観測のターンは ask を受け付けない |
| §6.1 | 同上 | 直前のターンが ask で操作が無いとき、assumed が null の value の ask が `ask_without_progress` で差し戻される |
| §6.3 | 同上 | 有効な invoke と、`superseded_fact_missing` になる状態更新の組で、操作が実行され、状態の版が変わらず、warn が1件出る。reply との組は直しへ回る |
| 全体 | `bun run verify -- --domain dialogue --domain capabilities --domain parametric3d` | 通過 |

### 7.3 実会話の確認（利用者の指示があってから行う）

`docs/cli-chat.md` の手順で、新しい検証用会話に §2.1 と同じ7発言を順に送る。

```sh
printf '%s\n' \
  'スマホを立てる台座を作ってください。幅80mm、奥行80mm、高さ35mmくらい' \
  '今日は何曜日ですか？' \
  '台座の縁を少し丸めてください。' \
  'ところで、さっきの作業はどこまで進んだ？' \
  '続けて、背もたれの角度を少し寝かせてください。' \
  'はい、その寸法で作ってください。' \
  '15度くらい寝かせてください。ほかの寸法はおまかせで、まず形を作ってください。' |
  bun run cli -- chat --conversation debug-3d-over-asking-1209a --json
```

| 見るもの | 合格の条件 |
|---|---|
| 1回目 | 同じターンで doc.write が成功し、返答が仮置きした値を伝える。質問で終わらない |
| 3・5回目 | doc.edit か doc.write が成功し、反映した数値を伝える |
| 6・7回目 | 質問が返らない。run が失敗しない |
| 2回目 | これまでどおり pass で会話エージェントが答える |
| `bun run logs -- --level warn` を runId で絞る | `dialogue.specialist_output_rejected` の回数、§6.1 の差し戻しの回数、§6.3 で状態更新を採らなかった回数を記録する |
| rollout（`data/codex-home/sessions/` の担当の推論） | 各ターンの `COLLABORATION_STATE` の question の数を記録する（§2.2 の未確認を埋める）。reply に質問が書かれた回数を数える |

固定試験・実会話の結果は分けて記録する。画面での表示は CLI では見えないので、下書きの中身は Web で確かめる。

## 8. 利用者に決めてほしいこと

| 決めること | 推奨 | 採らない場合 |
|---|---|---|
| §5（規則文の調整）を調整として進めてよいか。§5.2 は session 型の担当すべてに効く | 進める | 3D の SKILL（§5.1）だけにする |
| 質問を独立した行動（ask）にして host が差し戻す（§6.1） | 採る。「直前も質問だった」の判定だけ後の段階にしてよい | §5.3 の説明文の修正だけにする。規則に従わない質問は止められない |
| reply に質問が書かれて検査を避けられた場合の次の手 | まず実会話で回数を数える | 文面を読む検査、または仕分けの推論を足す（待ち時間が増える） |
| 状態の規則の変更（§6.2）を、状態つきの担当すべてに入れるか | 入れる | 3D の SKILL に同じ趣旨の文を置く（他の担当には効かない） |
| 状態更新の不備で操作を捨てない（§6.3） | 採る。不正 JSON の対処と同じ時に決める | 6・7回目の形（答えた後に何も出来ない）は、不正 JSON の対処が済むまで残る |
| 実会話の確認（§7.3）をいつ行うか | §5 の反映後に1回、§6 の反映後に1回 | — |

## 9. 実装結果（2026-12-09）

利用者の決定: §5 の調整を進める。§6.1（ask と host の差し戻し、「直前も質問だった」の判定を含む）を入れる。§6.2 を状態つきの担当すべてに入れる。§6.3 を入れる。

| 項目 | 置き場所 |
| --- | --- |
| 3D の SKILL | `parametric3d.bundle.json` に `skill:parametric3d.studio@3`・`package:parametric3d.studio@3`・`toolchain:parametric3d.studio@3`（binding・artifact は `@2` のまま） |
| 共通規則・返事の規則・状態の規則 | `specialist-turn/shared-agent`・`rules`・`state`。直しの規則（`correction`）の action の一覧に ask・pass を足した |
| 契約 | `specialist-action.ts` の `ask`（`reason`・`assumed`）。他の action は `reason`・`assumed` を持てない |
| 差し戻し | `specialist-turn.ts` の `askSentBack`。通した ask は reply として settle し、run に `specialist_asked` を残す（migration `dialogue/0061-specialist-asked`、`repository/specialist-asks.ts`）。次のターンは直前の完了ターンの印を `askedBefore` で受ける |
| 状態更新だけの不備 | `specialist-turn.ts` の `statefulAction`。内容の不備（`STATE_CONTENT_REJECTIONS`）だけを対象にし、session・版・receipt の食い違いは今までどおり |

固定試験: `dialogue/test/specialist-ask.test.ts` 4件（差し戻して作業が進む、target・consent は利用者へ、直前の質問の後の値の質問は1回差し戻す・作業が進んだターンは差し戻さない、契約の項目、invoke は状態更新の不備でも実行・reply は直しへ）。3つの仕組みはそれぞれ外すと試験が落ちることを確かめた。

### 9.1 実会話の確認（2026-12-09〜10、クラウドモデル）

前回（§2.1）と同じ7発言を、画面を開いた状態で API から送った（検証用会話。4回目だけ画面なし）。

| 回 | 前回（§2.1） | 1回目の確認 `debug-3d-over-asking-1209a` | 2回目の確認 `debug-3d-over-asking-1209b` |
| --- | --- | --- | --- |
| 1 台座を作って | 溝の幅・深さを質問 | doc.write を出したが出力上限で失敗 | doc.write。Forma が拒否（日本語の部品名）し「反映できませんでした」 |
| 3 縁を丸めて | 仮置きの許可を質問 | 状態つき契約の不正 JSON で失敗 | doc.write。Forma が拒否（`\| rot=(…)`） |
| 5 背もたれを寝かせて | 仮置きの許可を質問 | doc.write。Forma が拒否 | value の ask（assumed なし）が利用者へ |
| 6 はい、その寸法で | 角度を質問 | 空の出力で失敗 | ask を `ask_without_progress` で差し戻し、doc.write。Forma が拒否 |
| 7 15度、おまかせで | 不正 JSON で失敗 | ask の consent で「新しく作成してよろしいですか」 | 状態更新の不備を `specialist_state_skipped` で飛ばし、doc.write。Forma が拒否 |

1回目の後に直したもの:

| 見つけたこと | 対応 |
| --- | --- |
| 不正 JSON は3件とも `"text":"…"` の後に余分な `}` を置き、その後に `,"stateUpdate":{…}}` を続けていた。action の説明の例が `{…"text":"…"}` で閉じた形で、状態つき契約ではその例の後ろに状態更新を足していた | 状態つき契約の action の説明の例を、状態更新を同じオブジェクトに含む形にした（`specialist-action.ts` の `actionShape`）。2回目の確認では JSON で返した出力 7件がすべて有効だった |
| 担当が「新しく作成してよろしいですか」を consent の ask にした | reason の説明で consent を「未保存の作業の破棄や保存版への復元」に限り、「新しく作る・書き換えることへの同意には使わない」と書いた |

2回目の後に直したもの:

| 見つけたこと | 対応 |
| --- | --- |
| Forma が日本語の部品名と、`\|` の後の `rot=(…)` を拒否した。SKILL に名前の規則が無く、パイプの回転操作 `rot(rx,ry,rz)` が載っていなかった（Forma の文法は `ident ::= [a-zA-Z_] [a-zA-Z0-9_]*`、`rot(rx, ry, rz)` は変形の操作） | skill `@4`: 名前は英数字と `_`、at=・z0=・rot= は基本形の括弧の中だけ、操作の一覧に `rot(rx,ry,rz)` |
| SKILL は「拒否されたら直して一度だけやり直す」だが、binding `@2` は `doc.write` のやり直しを0回にしており、最初の拒否でターンが終わっていた | binding `@3` で `doc.write` のやり直しを1回にした。package・toolchain も `@4` |

3回目（`debug-3d-over-asking-1210c`）と4回目（`debug-3d-over-asking-1210d`。pass の規則を直した後）:

| 回 | 3回目 | 4回目 |
| --- | --- | --- |
| 1 台座を作って | 作成（仮置きした値を伝えた） | 提供元の空の出力で失敗（`cloud_agent_empty_output`） |
| 3 縁を丸めて | 1mm丸めた | 1.5mm丸めた |
| 5 背もたれを寝かせて | 5°寝かせて17°にした | 2回とも JSON でない文の質問を返し `specialist_invalid_contract` |
| 6 はい、その寸法で | 担当が pass し、会話エージェントが Claude Code へ依頼（割り当ては受付のみで端末は起動していない） | 担当が受けて10°傾けた |
| 7 15度、おまかせで | 15°に変更 | 15°に変更 |

3回目の後に直したもの: 画面に結び付いた担当の規則に「直前の返答や作業の内容を受けた返事・同意・作り直しの依頼も、この作業への依頼。pass は別の話題だと発言から分かるときだけ」を足した（`screen-bound.context.toml`）。

残ったこと（この提案の範囲外）:

| 事柄 | 観測 |
| --- | --- |
| 状態つき契約の括弧の数え違い | 4回目の6回目の1回目の出力は、最後に `}` が1つ多い（`Extra data`）。例の直しの後、余分な括弧は `"text"` の後から末尾へ移った。直しの推論で回復している |
| JSON の代わりに文を返す | 4回目の5回目は、質問を JSON でない文で2回返した。ask の形で返していれば利用者へ届いていた |
| 提供元の空の出力・出力上限 | 1回目の確認と4回目の1回目 |
| 会話エージェントが別の作業の話をした | 4回目の4回目は「さっきの作業」を進行中の別の調べものと解した |

利用者の決定（2026-12-10）: 括弧の整合は担当に負わせず、host が補う。実装: `specialist-brackets.ts` の `dropStrayClosers` が、ルートの後の閉じ括弧と、次の項目（`,`）の前でルートを閉じた括弧を取り除く。足すことはしない（途中で切れた出力を完成扱いにしない）。取り除いた後も読めなければ、元の出力のまま今までどおり直しの推論へ回す。対象は session 型の担当すべての出力（候補の配送の出力は別の decoder で対象外）。

同じ決定の続き: 5回目の確認（`debug-3d-over-asking-1210e`）の失敗は括弧ではなく、JSON でない文の質問（4件）、提供元の空の出力（2件）、末尾の `</final>`（1件）、状態更新の項目の欠け（`supersedes` が無い、2件）だった。状態更新の重さを減らすため、3D担当の binding を `@4` にして `collaborationState` を `host-bound`（版・session・出所の版は host が補い、担当は upserts・removals だけを書く。既存の形式）にした。toolchain `@5`。

6回目の確認（`debug-3d-over-asking-1210f`、host-bound と括弧の補いの後）: 担当が受けた5発言すべてが完了した。1回目は仮置きを伝えて作成、3回目は2mmの面取り、5回目は背もたれの角度を変更、7回目は15度にして浮いていた背もたれの配置も直した。6回目（「はい、その寸法で」）は、実測で浮いていた背もたれの配置を直してよいかを尋ねた（頼まれていない修正の提案で、SKILL の「提案は同意の後」に沿う）。括弧の補いが1回（7回目）、JSON の直しが2回あり、どちらも同じターンで回復した。会話エージェントは「さっきの作業」に版2の下書きと保留中を答えた。


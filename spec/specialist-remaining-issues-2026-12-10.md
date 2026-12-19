# 専門担当の残り課題の扱い（確認を重ねる問題の改善の後）

2026-12-10・実装済み。利用者が §7 を推奨どおりに決めた（2026-12-10）。結果は §8。

前提: [専門担当が作る前に確認を重ねる問題の改善提案](specialist-over-asking-improvement-2026-12-09.md) §9・§9.1、[専用エージェントの共通基盤と3D担当](.archived/dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) §4.5・§4.9・§10。対象のコードは commit `f03a4a4e`。

## 1. 目的と対象外

目的: 6回の実会話の確認（`debug-3d-over-asking-1209a`〜`1210f`）で残った事柄それぞれについて、原因・扱い・試験を決める。

対象外:

- モデル・profile の選び分け、温度などの推論設定の変更（単一の設定済みモデルを使う）。
- 発言の語句で経路を決める処理。規則に例文を足すこと。
- agency の自発の発話を減らす・止める変更。
- 固定試験「the specialist owns the answer from the handover commit」（`api/domains/dialogue/test/specialist.test.ts`）の失敗。別の作業の持ち分で、この提案では扱わない。

区分: 「調整」は既存設計の範囲内で、合意なしに進められるもの。「設計変更」は利用者の合意が要るもの。

## 2. 事実（コード・ログ・保存された返答で確かめたこと）

### 2.1 6回の確認の結果（担当が受ける5発言。保存された返答から）

| 確認 | 作業が進んだ | 質問・説明で終了 | 会話へ渡した | 返答なしで失敗 |
| --- | --- | --- | --- | --- |
| 1209a | 0 | 2（Forma 拒否の定型文1、consent の質問1） | 0 | 3 |
| 1209b | 0 | 5（Forma 拒否の定型文4、value の質問1） | 0 | 0 |
| 1210c | 4 | 0 | 1（Claude Code へ依頼された） | 0 |
| 1210d | 3 | 0 | 0 | 2 |
| 1210e | 0 | 1（下書きの説明） | 0 | 4 |
| 1210f | 4 | 1（提案への同意の質問） | 0 | 0 |

「返答なしで失敗」の回は、会話に assistant の発言が1件も残っていない（`messages` を読み取り専用で確認）。音声の利用者には無音になる。

### 2.2 ログの失敗の内訳（`data/logs/api.jsonl`・`api.jsonl.1`、runId で会話に結合）

| 事象 | 件数 | 場所 |
| --- | --- | --- |
| `inference.attempt_failed` `cloud_agent_empty_output` | 4（1209a 6回目の1推論目、1210d 1回目の1推論目、1210e 1回目の1推論目、1210e 3回目の2推論目＝直しの推論） | `api/domains/inference/adapters/cloud-agent-codex.ts:377`。所要 3.5〜4.8秒 |
| `inference.attempt_failed` `cloud_agent_output_limit` | 1（1209a 1回目） | `api/domains/inference/adapters/codex-transport.ts:362`。所要 300.9秒 |
| `dialogue.specialist_output_rejected` `(root):llm_json_unsafe_repair` | 17 | 括弧の数え違い・JSON でない文・末尾の `</final>` が同じ符号になり、ログでは区別できない |
| `dialogue.specialist_output_rejected` `stateUpdate.upserts.N.supersedes:invalid_type` | 3（1210d・1210e） | host-bound（binding `@4`）にする前 |
| 同じターンで2回続けて拒否（`repairAttempt: 1`） | 4（1209a 3回目、1210d 5回目、1210e 5回目・7回目） | `specialist_invalid_contract` で失敗 |

### 2.3 コードで確かめたこと

| 事柄 | 場所 |
| --- | --- |
| 通常の担当のターンは、提供元へ出力の schema を渡していない。渡すのは候補の配送（`candidateDelivery`）と観測のターン（`observedTurn`、`strictCloudOutput`）だけ。JSON で返すことは文で頼んでいるだけ | `api/domains/dialogue/service/specialist-turn.ts` `runTurn` の `larm.executeControl!` の引数 |
| JSON の decoder は、文の中から JSON を取り出さない（設計）。外すのは `<think>…</think>` と ``` の囲みだけ。末尾の `</final>` は外さない | `eumenes-interact` `core/shared/json.js` `bodyOf` |
| 直しの推論は1出力につき1回。直しの文は、どの種類の不備でも同じ文に issues を添えるだけ | `specialist-turn.ts` `specialistRepair`、`contexts/specialist-turn/correction.context.toml` |
| 空の出力は adapter が例外にし、担当のターンはそのまま失敗する（`classify: () => "fail"`）。やり直しは無い | `cloud-agent-codex.ts:150`・`:377`、`cloud-agent-claude.ts:432` |
| 他の呼び出し側は空の出力を受けて続けている。会話の返事は空の返事として扱い、ブラウザーの作業は「空の出力」として既存の直しの回数を使う | `api/domains/dialogue/service/routed-turn.ts:579`、`api/application/browser/browser-task-runner.ts:454` |
| 「出力上限」1件は出力トークンの上限（`MAX_OUTPUT_TOKENS = 24_576`、`specialist-turn.ts:61`・`:613`）ではなく、提供元の stream の受信量の上限（1行 1MiB、1ターン 4MiB） | `codex-transport.ts:15`・`:16`・`:362` |
| 渡された発言の返事には、`## State` に「{担当名}の作業中に、今回の発言だけが自分に渡された（作業「…」）」の1行が入る。この行と依頼の出し方を結ぶ規則は無い | `api/domains/dialogue/service/generation-prepare.ts` `handoffLine`、`contexts/agency/always-on-reply.context.toml` |
| 「作業を変える依頼を出しません」の規則（`contexts/agency/screen-work.context.toml`）は、自発の回の推論にだけ付く。利用者の発言に答える回には付かない | `api/application/agency/always-on-scope.ts:403`〜`:416` |
| 返事ごとの規則は、状態の項目と host の印で付ける（発言の語句では付けない） | `api/application/agency/always-on-reply-state.ts` `replyRules` |

## 3. 課題ごとの扱い

### 3.1 一覧

| 課題 | 扱い | 区分 |
| --- | --- | --- |
| JSON の代わりに文を返す | 拒否の種類をログに残す。文だったときの直しの文を専用にする | 調整 |
| 〃 | 直しの推論にだけ出力の schema を渡す | 設計変更（上の2つの後、件数を見て決める） |
| 提供元の空の出力 | 担当のターンで、空の出力を「契約に合わない出力」として直しの推論へ回す | 設計変更（小） |
| stream の受信量の上限（1件） | 直さない。件数を見る | — |
| 末尾の `</final>` | host が、完結した JSON の後ろの閉じタグだけを取り除く | 設計変更（小。括弧の決定の延長） |
| 確認ごとのばらつき | 直さない。確認の取り方を変える（§5.2） | — |
| 会話エージェントが「さっきの作業」を別の作業と解した | 直さない。件数を見る | — |
| 渡された曖昧な発言が Claude Code へ依頼された | 渡された発言の返事に、その作業への依頼を別の担当へ出さない規則を付ける | 設計変更 |
| 「寝かせて」の向き | 3D の SKILL に、基準を確かめてから増減を決め、基準と前後の値を伝える1行を足す | 調整 |
| 他の作業の固定試験の失敗 | 対象外 | — |

### 3.2 JSON の代わりに文を返す

原因:

- コードで確かめたこと: 通常のターンには出力の形を強制する仕組みが無い（§2.3）。文で返った出力は decoder が拒否し、直しの推論に回る。直しの文は不備の種類を言わない（issues は `(root):llm_json_unsafe_repair` だけ）。1210d の5回目は、直しの出力も8秒後に同じ符号で拒否された。
- 未確認: 拒否された17件のうち、どれが文だったか。ログに出力の本文は無く、符号も同じ。「1210d で2件、1210e で4件」は実施時の記録による。
- 未確認: なぜそのターンで文になるか。入力の差は確かめていない。

提案:

| 案 | 内容 | 区分 | 推奨 |
| --- | --- | --- | --- |
| 拒否の種類をログに残す | `dialogue.specialist_output_rejected` に項目 `shape` を足す。値は下の表。本文は残さない | 調整 | 進める |
| 文だったときの直しの文 | `shape` が `not_object` のとき、直しの文に下の1文を足す | 調整 | 進める |
| 直しの推論にだけ出力の schema を渡す | 直しの推論の `executeControl` に、担当の契約の schema を渡す（クラウドは `strictCloudOutput` の形、受け取りは `unpack`）。最初の推論は今のまま | 設計変更 | 上の2つを入れた後の確認で `not_object` の2回連続が残れば入れる |
| すべての推論に出力の schema を渡す | 同上を全推論に | 設計変更 | 採らない。`strictCloudOutput` は開いたオブジェクト（`arguments`）を文字列にするので、Forma のスクリプトが二重のエスケープになり、成功している経路の不正 JSON を増やす恐れがある |
| host が文をそのまま利用者へ届ける | — | 設計変更 | 採らない。質問の差し戻し（`askSentBack`）を通らず、確認を重ねる問題へ戻る。新しいフォールバックでもある |

`shape` の決め方（`specialist-turn.ts`。decoder が拒否した出力だけ。`<think>` と ``` の囲みを外した後の文字列で判定）:

| `shape` | 条件 |
| --- | --- |
| `empty` | 空白だけ |
| `not_object` | 最初の文字が `{` でない |
| `trailing_text` | ルートのオブジェクトが閉じた後に、空白以外の文字がある |
| `syntax` | 上のどれでもない |
| （項目なし） | JSON は読めて、契約の項目の不備で拒否された |

足す直しの文（新しい文脈 `api/domains/dialogue/contexts/specialist-turn/correction-not-object.context.toml`）:

```
直前の出力はJSONオブジェクトではなく文でした。利用者に伝える文はtextに入れます。尋ねるならactionをaskにしてreasonを付け、説明や報告ならreplyにします。JSONオブジェクトを一つだけ返し、その外に文字を書きません。
```

契約（`specialist-turn.ts`）:

```ts
type RejectedShape = "empty" | "not_object" | "trailing_text" | "syntax";
/** decoder が拒否した出力の形。本文を読まず、文字の位置だけで決める。 */
function rejectedShape(raw: string): RejectedShape;
// specialistRepair(input, raw, violations, callsLeft, shape?: RejectedShape)
// ログ: log.warn("dialogue.specialist_output_rejected", { reason, repairAttempt, violations, shape? })
```

`shape` は logger の許可リスト（`api/infrastructure/logger.ts`）に足す。

固定試験（`api/domains/dialogue/test/specialist-turn.test.ts`）:

- 1推論目が文、2推論目が ask の JSON のとき、質問が利用者へ届く。2推論目の入力に上の1文が入っている。warn の `shape` が `not_object`。
- 1推論目が括弧の欠けた JSON のとき、直しの文に上の1文が入らない。`shape` が `syntax`。
- `api/domains/dialogue/test/specialist-prompt.test.ts`: 新しい文脈が読める。

実会話での確かめ方: §5.2 の回数で7発言を送り、`shape` ごとの件数と、`repairAttempt: 1` の `not_object` の件数を記録する。後者が0なら schema の案は入れない。

### 3.3 提供元の空の出力

原因:

- コードで確かめたこと: adapter が空の出力を例外にし、担当のターンは1回目で失敗する。4件のうち3件はターンの最初の推論、1件は直しの推論（§2.2）。
- 未確認: 提供元が空を返す理由。ログには所要時間（3.5〜4.8秒）しか無い。

提案（設計変更・小、推奨）: `runTurn` で、`executeControl` が空の出力の例外（`cloud_agent_empty_output`、`chat_output_empty`）で終わり、呼び出し元の中断でないとき、契約に合わない出力として扱う。

| 条件 | host の扱い |
| --- | --- |
| 空の出力、そのターンでまだ直しをしていない、推論の残りがある | 直しの推論へ回す。issues は `{ path: "", code: "empty_output" }`、`shape` は `empty`。直しの文に下の1文を足す |
| 空の出力、直しの後、または推論の残りが無い | 今の拒否と同じ（操作が成功していれば `updated()`、無ければ `specialist_invalid_contract` か `specialist_turn_limit`） |
| 中断・時間切れ・他の例外 | 今のまま |

足す直しの文（`correction-empty.context.toml`）:

```
直前の出力は空でした。契約どおりのJSONオブジェクトを一つ返します。
```

- 直しは1出力につき1回、推論は `maxModelCalls` まで、という既存の回数の中で行う。回数は増やさない。
- adapter の層でのやり直しは採らない。会話の返事とブラウザーの作業が、空の出力をそれぞれの意味で受けている（§2.3）。
- 合意が要る理由: 提供元の失敗を担当のターンの中で続行する扱いは、今の設計に無い。先例はブラウザーの作業にある。

未確認（実装の最初に確かめる）:

- 失敗した control の要求（`captureControlInTransaction` の行）が、次の推論の capture と採用の検査（`requestFor`・`bindAnswerAuthorityInTransaction`）を妨げないか。subject は推論の番号を含むので別の行になる。
- ローカルの経路で空の出力がどの名前の例外になるか（`chat_output_empty` は会話の返事の経路で確認した名前）。

固定試験（`specialist-turn.test.ts`）:

- 1推論目が空の出力の例外、2推論目が invoke のとき、操作が実行され返答が届く。warn の `shape` が `empty`。
- 2回続けて空のとき、`specialist_invalid_contract` で失敗する（今と同じ結末）。
- 中断による例外は直しへ回らない。

実会話での確かめ方: `inference.attempt_failed` の `cloud_agent_empty_output` の後に、同じ runId で次の推論が成功し、返答が残ること。

stream の受信量の上限（1209a の1回目、300.9秒）: 直さない。出力トークンの上限ではなく、受信量の上限に当たっている。後の5回の確認で再発していない。原因（何が上限を超えたか）は未確認。再発したら、`maxOutputTokens` ではなく `codex-transport.ts` の受信の内訳から調べる。

### 3.4 末尾の `</final>`

原因: 提供元の出力に、JSON の後ろの閉じタグが混じった。decoder は外さない（§2.3）。直しの推論で回復できるが、推論が1回増える。発生は1件（1210e。どの拒否かはログで特定できない）。

提案（設計変更・小、推奨）: 括弧と同じく host が補う。`api/domains/dialogue/service/specialist-brackets.ts` に足す。

```ts
/**
 * 完結したルートのオブジェクトの後ろが閉じタグ（</名前>）だけのとき、それを取り除く。
 * 開きタグ・文・途中で切れた出力は対象外。何も足さない。
 */
export function dropTrailingCloseTags(text: string): { text: string; dropped: number };
// 後ろの部分が /^(\s*<\/[A-Za-z][\w-]*>)+\s*$/ に合うときだけ取り除く
```

- `parseSpecialistJson` で、decoder が拒否したときに `dropStrayClosers` と合わせて1度だけ試す。読めなければ元の出力のまま直しへ回す。
- warn は既存の `dialogue.specialist_output_completed` に `kind: "close_tag"` を足す（括弧は `kind: "bracket"`）。`kind` は logger の許可リストに既にあるか確かめる。
- 合意が要る理由: 2026-12-10 の決定は括弧だけを対象にしている。対象を閉じタグへ広げる。

固定試験（`api/domains/dialogue/test/specialist-brackets.test.ts`）: `{…}</final>` と `{…}\n</final>\n` は取り除く。`{…} 以上です`、`<final>{…}</final>`、`{…</final>`、文字列の中の `</final>` は変えない。

実会話での確かめ方: `specialist_output_completed` の `kind: "close_tag"` の件数。`shape: "trailing_text"` の拒否が残れば、後ろに何が付いているかを rollout で確かめる。

### 3.5 確認ごとのばらつき

直さない。同じ発言で結果が変わるのは、単一の設定済みモデルの推論そのものの性質で、モデルの選び分けや推論設定の変更は対象外。例文で出力を固定することもしない。

扱いは2つ:

- ばらつきが「返答なしの失敗」になる経路を減らす（§3.2〜§3.4）。§2.1 の失敗9件の内訳は、空の出力が4件、2回続けての拒否が4件、受信量の上限が1件。
- 1回の確認で合否を決めない（§5.2）。

### 3.6 会話エージェントが「さっきの作業」を別の作業と解した

事実（4回目の発言。画面なしで送ったので、担当を通らず会話エージェントが直接答えた）:

| 確認 | 返答 |
| --- | --- |
| 1209a | 3D の作業が保留中と答え、どちらの作業かを尋ねた |
| 1209b | 3D の作業が保留中。別の作業なら対象を、と添えた |
| 1210c | 3D は版2の下書きで保留中。調査も進行中と添えた |
| 1210d | 調べもの（NFKC）の完了を答えた。3D に触れなかった |
| 1210e | 3D が保留中。別の予定もあり、どちらか特定できないと答えた |
| 1210f | 3D のことなら版2の下書きで保留中。別の作業なら作業名を、と添えた |

原因: 6回のうち1回。`## State` には担当との作業の行（`api/domains/dialogue/service/state-text.ts:121`）と、調べもの・担当の仕事が並ぶ。「さっき」がどれを指すかはモデルの解釈。1210d は1回目の発言が空の出力で返答なしに失敗しており、3D のやり取りが薄かった。その時点の `## State` の中身は未確認。

扱い: 直さない。指示語をどの作業に結ぶかを規則や host の優先順位で決めると、新しい優先順位の導入になり、語句で経路を決めない方針にも反する。§3.3 で1回目の失敗が減れば、同じ条件は起きにくくなる。§5.2 の確認で、3D に触れない返答の件数を数える。

### 3.7 渡された曖昧な発言が Claude Code へ依頼された

原因:

- 1210c の6回目。担当が「はい、その寸法で作ってください」を pass にし、会話エージェントが Claude Code へ依頼した（返答「Claude Codeへの依頼を受け付けました。」、後に「担当のClaude Codeが完了できませんでした。」）。
- 担当の側の規則は直した（`screen-bound.context.toml`）。1210d〜1210f では同じ発言を担当が受けている。
- 会話エージェントの側は変わっていない。渡された発言の返事には `## State` の1行があるだけで、規則は「専門作業の実行を頼まれたら find_toolchain」「作業が決まっていれば delegate」のまま（§2.3）。担当が再び誤って渡せば、同じことが起きる。
- 設計（共通基盤 §4.9）は、会話エージェントの自発の回の依頼だけを止めている。渡された発言への返事は決めていない。

提案:

| 案 | 内容 | 区分 | 推奨 |
| --- | --- | --- | --- |
| 渡された発言の返事に規則を付ける | host の印（session が active のまま渡された）があるとき、下の規則を `## Rules` に足す。解釈はモデルがする | 設計変更 | 採る |
| 会話エージェントが発言を担当へ戻す | 戻す道具を足し、戻された発言を担当は pass にできない | 設計変更（経路の追加） | 今は採らない。上の規則を入れた後も件数が残れば検討する |
| 画面の作業中は host が依頼を止める | — | 設計変更 | 採らない。host は発言の中身を読まないので、作業と関係のない依頼（Claude Code での実装など）も止めてしまう |

足す規則（新しい文脈 `api/domains/dialogue/contexts/agency/rules-passed.context.toml`）:

```
- `## State` に「作業中に、今回の発言だけが自分に渡された」とあるとき、その作業は画面で続いています。今回の発言がその作業を作る・変える・続ける依頼に読めるときは、別の担当を探さず、依頼も出しません。その作業への依頼として受け取れなかったことを一言で伝え、何を変えたいかを尋ねます。その作業と関係のない依頼や質問には、いつもどおり答え、必要なら担当を探します。
```

契約（`api/application/agency/always-on-reply-state.ts`）:

```ts
export function replyRules(
	state: Record<string, unknown>,
	lastMessage: string,
	summarized = false,
	/** 今回の発言は、active のままの担当の作業から渡された（host の印）。 */
	passedFromWork = false,
): string[];
```

- 印は `forwardToMain` の `state === "active"` の引き渡し（`specialist-settle.ts` `settlePass`）だけ。担当が離れた引き渡し（suspended・ended・closing）には付けない。
- 未確認: `replyRules` の呼び出し元（`api/application/agency/always-on-ports.ts:145`）へ、この印を届ける経路。`claim.payload.specialistHandoff` は dialogue の `generation-prepare.ts` にある。実装の最初に確かめる。下位の domain が上位を参照しない形で渡す。
- 規則の追加で会話の返事の固定入力が増える。`fixed-input-size.json` の記録を更新する。

固定試験:

- `api/application/agency/` の返事の規則の試験: 印があるとき規則が入り、無いとき入らない。担当が離れた引き渡しでは入らない。
- `api/domains/dialogue/test/specialist-screen-bound.test.ts`: pass の後の generation に印が渡る。

実会話での確かめ方: 画面を開いたまま、担当が pass にした発言の runId で、会話エージェントの `find_toolchain`・`delegate` の呼び出しが無いこと。関係のない発言（「今日は何曜日ですか？」）はこれまでどおり答えること。担当が pass にしなければ確かめられないので、件数として記録する。

### 3.8 「背もたれを少し寝かせて」の向き

事実:

| 確認 | 返答 |
| --- | --- |
| 1210c 5回目 | 「背もたれを現在より5°寝かせて、傾きを17°にしました。」 |
| 1210f 5回目 | 「背もたれの角度を12度から10度に変更しました。」 |
| 1210d 6回目 | 「背もたれを後ろへ10°傾ける設定にしました。」（5回目は失敗。前の値は不明で、向きの食い違いとは言えない） |

- 1210f の最終のスクリプトは `back = box(80,8,70,z0=35,at=(0,28,2.351),rot=(15,0,0))`。垂直の板を X 軸まわりに回す形で、値が大きいほど寝る。5回目が同じ形なら、12→10 は立てる向きで、依頼と逆。
- 未確認: 5回目の時点のスクリプト（下書きは現在の版だけが残る）。逆だったことは確定していない。
- 返答は前後の値を言っているが、何を基準にした角度かを言っていない。利用者は向きを確かめられない。
- SKILL `@4` は「量が数値で示されていない変更は、今の形の寸法に対して控えめな量を自分で決めて反映し、反映した数値を返答で伝える」。向きと基準には触れていない。

提案（調整）: `api/domains/capabilities/bundles/parametric3d.bundle.json` に `skill:parametric3d.studio@5` を足す。`@4` の本文は変えない。「## 作り方」の「量が数値で示されていない変更は…」の次に1行足す。

```
- 向きや増減を言葉で示された変更は、変える数値がスクリプトで何を基準に測られているか（どの向きが0で、増やすとどちらへ動くか）を確かめてから増減を決める。返答では、その基準と、変更前・変更後の値を伝える。
```

| 項目 | 版 |
| --- | --- |
| skill | `@5`（追加） |
| package | `@5`（skill `@5` を指す） |
| toolchain | `@6` |
| binding・artifact | 変えない（binding `@4`） |

手順は `docs/toolchain-extension.md` と `.claude/skills/data-driven-toolchain/SKILL.md` に従う。`docs/parametric3d.md` に1行足す。

固定試験: `bun run verify -- --domain capabilities --domain parametric3d`。`@5` の参照が解決し、`@4` 以前の本文が変わっていない。

実会話での確かめ方: 5回目の返答が基準と前後の値を言い、その直後の下書きのスクリプト（Web の画面のソース）で、値が寝る向きに動いていること。§5.2 の回数で件数を記録する。

## 4. 作業の分け方

| 単位 | 書いてよい場所 | 依存 | 分割 |
| --- | --- | --- | --- |
| 担当の出力の受け取り（§3.2 の調整2つ、§3.3、§3.4） | `api/domains/dialogue/service/specialist-turn.ts`、`specialist-brackets.ts`、`api/domains/dialogue/contexts/specialist-turn/correction-not-object.context.toml`・`correction-empty.context.toml`（新規）、`api/domains/dialogue/test/specialist-turn.test.ts`・`specialist-brackets.test.ts`・`specialist-prompt.test.ts` | §3.3・§3.4 の合意 | 分割しない（同じ `runTurn` の拒否の分岐と `parseSpecialistJson` を触る） |
| 渡された発言の返事の規則（§3.7） | `api/domains/dialogue/contexts/agency/rules-passed.context.toml`（新規）、`api/application/agency/always-on-reply-state.ts`・`always-on-ports.ts`、印を渡すのに要る dialogue の箇所、対応する試験 | §3.7 の合意 | 独立 |
| 3D の SKILL（§3.8） | `api/domains/capabilities/bundles/parametric3d.bundle.json`、`docs/parametric3d.md` | なし | 独立 |

2026-12-10 時点で未コミットの変更があるファイル: `specialist-turn.ts`、`specialist-action.ts`、`specialist-settle.ts`、`specialist-turn-prompt.ts`、`always-on-reply-state.ts`、`dialogue/test/specialist.test.ts`。担当に渡す前に `git status` で確かめ、他の作業の変更を巻き込まない。

呼び出し側が最後に行うもの:

- `api/infrastructure/logger.ts` の許可リスト（`shape`。`kind` は既にあるか確かめる）。
- `bun run context:build`（`.s11tnext/catalog.json`）と `fixed-input-size.json` の記録の更新。
- bundle から生成されるファイル。
- `docs/dialogue.md` の担当の節（空の出力の直し、閉じタグの補い、渡された発言の規則）、`spec/README.md` の索引。
- `bun run dev:apply`。

## 5. 検証

### 5.1 固定試験

| 対象 | 試験 |
| --- | --- |
| 担当の出力の受け取り | §3.2〜§3.4 の試験。`bun run verify -- --domain dialogue` |
| 渡された発言の返事の規則 | §3.7 の試験。`bun run verify -- --domain dialogue` と agency の利用側 |
| 3D の SKILL | `bun run verify -- --domain capabilities --domain parametric3d` |

### 5.2 実会話の確認（利用者の指示があってから行う）

前回と同じ7発言を、新しい検証用会話で3回送る（1回では合否を決めない。§3.5）。手順は前の提案の §7.3 と `docs/cli-chat.md`。

| 記録するもの | 見る場所 |
| --- | --- |
| 担当が受けた5発言の結末（作業が進んだ・質問・渡した・返答なしの失敗）を回ごとに | 会話の返答と run の状態 |
| `specialist_output_rejected` の `shape` ごとの件数、`repairAttempt: 1` の件数 | `bun run logs -- --level warn` を runId で絞る |
| 空の出力の後に同じターンで回復した件数 | `inference.attempt_failed` と、同じ runId の後続 |
| `specialist_output_completed` の `kind` ごとの件数 | 同上 |
| 4回目の返答が 3D の作業に触れたか | 会話の返答 |
| pass の後に会話エージェントが依頼を出した件数 | runId の道具の呼び出し |
| 5回目の返答の基準・前後の値と、スクリプトの向き | 返答と Web の画面のソース |

合格の目安: 返答なしの失敗が3回の合計で0。残った場合は `shape` の内訳から次を決める（`not_object` が2回続くなら §3.2 の schema の案）。

固定試験と実会話の結果は分けて記録する。

## 6. リスクと未確認

| 項目 | 内容 |
| --- | --- |
| 直しの文が効かない | 文で2回続けて返る形（1210d の5回目）は、専用の文でも残り得る。そのときの次の手は §3.2 の schema の案 |
| 空の出力の直しが、提供元の障害の間は無駄になる | 直しは1回だけで、回数は既存の上限の中。待ち時間は1推論ぶん（実測では空の出力は約4秒で返る） |
| 閉じタグの補いが、切れた出力を完成扱いにする | 対象は、ルートが完結した後ろの閉じタグだけ。足さない |
| 渡された発言の規則で、関係のない依頼まで出さなくなる | 文は「その作業を作る・変える・続ける依頼に読めるとき」に限っている。§5.2 で関係のない発言の返答を確かめる |
| 渡された発言に「何を変えたいか」を尋ねる | 利用者に1往復を求める。担当の規則を直した後の発生は0件（1210d〜1210f）で、頻度は低い見込み |
| 未確認 | 拒否17件のうち文・閉じタグの件数（§3.2）。空の出力の理由（§3.3）。失敗した control の要求の後始末（§3.3）。印を `replyRules` へ届ける経路（§3.7）。1210f の5回目のスクリプト（§3.8）。1209a の受信量の上限の原因（§3.3）。返答なしで失敗したターンが音声でどう伝わるか（この提案では扱っていない。[失敗の知らせ](specialist-silent-failure-notice-2026-12-10.md)で実装） |

## 7. 利用者に決めてほしいこと

| 決めること | 推奨 |
| --- | --- |
| 空の出力を、担当のターンの中で直しの推論へ回してよいか（§3.3） | よい |
| 完結した JSON の後ろの閉じタグを host が取り除いてよいか（§3.4） | よい |
| 渡された発言の返事に、その作業への依頼を別の担当へ出さない規則を付けてよいか（§3.7） | よい |
| 直しの推論にだけ出力の schema を渡す案（§3.2）を、今入れるか、件数を見てからにするか | 件数を見てから |
| 「さっきの作業」の取り違え（§3.6）とばらつき（§3.5）を直さず、件数を数えるだけでよいか | よい |
| 返答なしで失敗したターンを利用者へどう伝えるかを、別の提案として起こすか | 起こす（§2.1 の失敗9件はすべて無音） |
| 実会話の確認（§5.2、3回）をいつ行うか | 調整と合意した項目の反映後に1度 |

## 8. 実装と確認の結果（2026-12-10）

利用者の決定: §7 の推奨どおり。空の出力の直し・閉じタグの補い・渡された発言の規則を入れる。schema を直しの推論にだけ渡す案は件数を見てから。ばらつきと「さっきの作業」の取り違えは数えるだけ。返答なしの失敗の伝え方は別の提案（[専門担当のターンが返事なしで失敗したときの知らせ](specialist-silent-failure-notice-2026-12-10.md)）。

| 項目 | 置き場所 |
| --- | --- |
| 拒否の形 `shape` | `specialist-brackets.ts` の `rejectedShape`（decoder の `bodyOf` と同じく `<think>` と fence を外して判定。配列は文として扱わない）。warn `dialogue.specialist_output_rejected` の `shape`（logger の許可リストに追加） |
| 文・空の出力の直しの文 | `contexts/specialist-turn/correction-not-object`・`correction-empty`。`specialist-prompt.ts` の `correctionMessage` が `shape` で足す |
| 空の出力 | `specialist-turn.ts` の `runTurn`。`cloud_agent_empty_output`・`chat_output_empty`（中断を除く）を `empty_output` の拒否として既存の1回の直しへ |
| 閉じタグ | `specialist-brackets.ts` の `dropTrailingCloseTags`（先頭の `<think>` は残して飛ばす）。`parseSpecialistJson` を同じファイルへ移し、括弧の後に閉じタグを試す。warn `dialogue.specialist_output_completed` の `kind`（`bracket`・`close_tag`） |
| 渡された発言の規則 | `contexts/agency/rules-passed`。`always-on-reply-state.ts` の `replyRules` が、`## State` の host の行（`- {担当}${PASSED_FROM_ACTIVE_WORK}（作業「…」）`、定数は `dialogue/contracts/specialist.ts`）があるときだけ付ける。利用者の語や作業名・ファイル名の行では付かない |
| 3D の SKILL | `skill:parametric3d.studio@5`（向きの基準と前後の値）と `@6`（回転の向き。下の確認で足した）。package `@6`、toolchain `@7`、binding `@4` のまま |
| `ask` の `target` の説明 | 「依頼がどの作業・どの部分を指すかが一意に決まらない。位置・寸法・つなぎ方など、作業に要る値の問いには使わない（value）」に絞った（下の確認で、置き場所の問いが target で利用者へ届いたため） |

固定試験: `dialogue/test/specialist-output-repair.test.ts` 5件（文の後の ask が利用者へ届き直しの文が入る、壊れた JSON には文の直しを入れない、空の出力の後に同じターンで操作が成功、2回続けての空は `specialist_invalid_contract`・他の提供元の失敗は直さない、閉じタグを補う）、`specialist-brackets.test.ts` に3件、`agency/always-on-reply-state.test.ts` に1件。空の出力の直しと閉じタグの補いは、外すと試験が落ちることを確かめた。dialogue・agency・toolchain の試験 1021件成功。

### 8.1 実会話の確認（クラウドモデル、画面を開いた状態で API から7発言）

| 確認 | 担当が受けた発言の結末 | 返答なしの失敗 | 拒否の形（すべて同じターンの直しで回復） | 閉じ括弧の補い |
| --- | --- | --- | --- | --- |
| `debug-3d-remaining-1210a` | 作成・丸め・10°・15°。5回目（背もたれ）は担当が会話へ渡し、会話エージェントは依頼を出さずに尋ねた（`rules-passed`） | 0 | `not_object` 1、契約の項目 1 | 1 |
| `debug-3d-remaining-1210b` | 作成・丸め・10°。6・7回目は背もたれのつなぎ位置を `target` で尋ねた | 0 | `not_object` 2 | 1 |
| `debug-3d-remaining-1210c` | 作成・面取り・10°・15°。6回目は「その寸法」がどれかを尋ねた | 0 | `not_object` 2、`trailing_text` 1 | 1 |

- 返答なしの失敗は21発言で0件（前の6回では30件中9件）。空の出力は起きなかった。`not_object` は5件すべてが1回の直しで回復し、2回続けての拒否は0件。schema を直しの推論にだけ渡す案は入れない。
- 4回目の「さっきの作業」は、1210a で別の調べものを答えた（3回中1回）。数えるだけ（§3.6）。
- 「寝かせて」の向き: 1210b・1210c は背もたれ（+y 側）に `rx=+10` を書き、返答は「上端が後ろへ傾く」だった。Forma 0.4.5 で実測すると、rx を正にすると部品の上側は −y 側へ動く（中心まわり。`|` の後の rot は原点まわり）。前へ倒す向きで、依頼と逆。`@5` の1行では防げなかったため、回転の向きを SKILL `@6` に書いた。
- 1210b の6・7回目は、置き場所の値を `target` として尋ね、差し戻されずに利用者へ届いた（7回目は「おまかせ」の後）。`target` の説明を絞った。

追加の確認（`debug-3d-remaining-1210d`、SKILL `@6` と `target` の説明の後）:

| 回 | 結末 |
| --- | --- |
| 1・3回目 | 作成（仮置きを伝えた）、2mmの丸み |
| 4回目（会話エージェント） | 調べものの進み具合を先に答え、3D の下書き版2・保留中も添えた |
| 5回目 | 「上端が後方へ動く向きに5°寝かせました」。スクリプトは背もたれ（y=24、受けは y=−8）に `rot=(5,0,0)` |
| 6回目 | 「その寸法」が背板と受けのどちらかを尋ねた（value の問いの差し戻しが1回あり、2回目が利用者へ） |
| 7回目 | 「15度」が垂直からの合計か、今の5°への追加かを尋ねた |

- 返答なしの失敗は0件（4回の確認で28発言中0件）。拒否は `not_object` 1件で、同じターンで回復した。
- 向きは `@6` の後も逆だった。受けが −y 側、背もたれが +y 側の形で rx を正にしており、上端は前（−y）へ倒れる。返答は「後方へ」と言っている。回転の向きを SKILL に書くだけでは直らなかった。**未解決**。次の手の候補は、(1) 担当が書いた後に、倒した部品の上端と下端の位置を host が実測して返す（Forma の inspect は部品の外形の範囲だけで、倒れた向きは範囲から読めない）、(2) 「倒す」操作を Forma の側に足す、のどちらか。どちらも設計変更で、利用者の判断が要る。→ 利用者が (2) を選び、[部品を倒す操作](.archived/parametric3d-tilt-operation-2026-12-10.md)として実装した（Forma は外部の部品のため、host の道具として足した）。
- 6・7回目の問いは、指す対象・基準が二通りに読める場合で、`target` の説明の範囲内。

# 専用エージェントの共通基盤（記憶の共有・画面に結び付いた切替）と3Dモデリング担当の拡張 実装計画

作成日: 2026-12-09。状態: **第3稿・合意待ち**（第2稿で独立レビューの指摘19件を反映。第3稿で利用者の決定「同じエージェントに見せる」「提案はよいが勝手な改修は抑える」「作業の記録は引き継がず、やりきった結果は会話エージェントが把握する」を反映）。

関連: [Forma パラメトリック3D 設計](.archived/forma-parametric3d-toolchain-design-2026-12-06.md)（MVP 実装済み）、[サブエージェントの二つの型](.archived/subagent-task-and-session-agents-design-2026-10-18.md)、[ContextWindow 仕様](context-window-spec-2026-10-24.md)、[会話の入力の仕様](conversation-input-spec-2026-10-26.md)、[パラメトリック3Dモデリング](../docs/parametric3d.md)

## 1. 前提と目的

利用者の決定（2026-12-09）:

| 論点 | 決定 |
| --- | --- |
| 専用機能の担い手 | 専用機能ごとに専用エージェント（session 型の専門担当）を作る。3Dモデリングが最初の1つで、今後も増える |
| 記憶 | 担当ごとに記憶が分かれ、過去の作業を覚えていない状態は利用体験が悪い。記憶は全エージェントで共有する |
| 切替 | 担当の画面（Artifact）が開いている間は、その担当が利用者の発言を受ける（利用者の提案） |
| 見え方 | 利用者から見て、専門担当も会話エージェントと同じエージェントに見えるようにする（§4.8） |
| 自発行動 | 専用の作業の中で自分から提案するのはよい。頼まれていない改修を勝手に入れることは抑える（§4.9） |
| 引継ぎ | 作業の記録（やりとりの経過）は会話エージェントへ引き継がない。やりきった結果は会話エージェントが確実に把握する（§4.3） |

方針は **「記憶は1つ、エージェントは複数」**。共通基盤（記憶の共有、画面に結び付いた切替、画面の選択の共有）は session 型の担当すべてに効く形で作り、3D担当はその上に載せる。今後の専用担当は bundle の指定だけで同じ振る舞いを得る。

完了条件:

| 場面 | 完了条件 |
| --- | --- |
| 3D画面を開いて「直径80mmの台座に支柱を4本」 | 会話エージェントの推論を経ずに3D担当が受けて作り、実測で検証する |
| 台座を保存して画面を閉じ、会話で「さっきの台座、何mmだっけ」 | 会話エージェントが記憶の結果の記録か `## State` の担当の作業の行（§4.3）から、保存版と外形を答える |
| 翌日以降に会話で「前に作った台座と同じ大きさのケースを作りたい」 | 会話エージェントが記憶の結果の記録から台座の外形を知っている（やりとりの経過を読まずに） |
| 3D担当に「支柱を5mm高くして」 | 支柱だけを直す。補強などの改善は提案に留め、同意を得るまで入れない |
| 記憶に「壁厚は2mmが好み」が在る状態で3D画面を開き「いつもの壁厚で箱を作って」 | 3D担当が `read_memory` で壁厚を読み、使った値と根拠を返答で示す |
| 3D画面を開いたまま「明日の天気は？」 | 会話エージェントが答える。session は active のまま続き、次の3Dの発言は3D担当が受ける |
| 画面で部品 `post_1` を選んで「これを5mm高くして」 | 3D担当が選択中の部品を知り、その部品だけを直す |
| 「ひとつ前の保存版に戻して」 | 保存版の履歴から下書きを戻す。保存版は消えない |
| 3D担当に「壁厚は2mmが好みだと覚えておいて」 | その発言だけを会話エージェントへ渡し、`memory` で記録される。session は続く |

## 2. 現状（2026-12-09 にコードで確認した事実）

| 項目 | 現状 | 根拠 |
| --- | --- | --- |
| session 中の発言の扱い | 受付時に `specialist_dialogue` の印を付け、記憶の学習と会話エージェントの文脈の両方から外す。session が終わっても外れない | `dialogue/service/intake.ts:296`、`specialist-start.ts:131`、`specialist-settle.ts:66`、`specialist-core.ts:331` |
| 印の読み手 | 印は message 単位の除外として広く読まれている。agency の反応・記録・参照（`always-on-feed.ts:31`、`always-on-runtime.ts:60`、`always-on-recall.ts:108`、`input.ts:236`、`always-on-ports.ts:367,454`、`always-on-flow.ts:134`、`reply-note-search.ts:91`）、読む道具（`executor-read.ts:117,416`）、要約（`summary-format.ts:317`）、World の抽出（`world/service/extraction-intake.ts:150`、`curation-plan.ts:71`、`curation-prepare.ts:60`）、Live 音声の履歴（`application/media/live-voice.ts:54`）、調べもの担当の会話履歴（`application/toolchain/research-history-ports.ts:24,322`）、task の出所検査（`task-execution-sources.ts:123`）、`toolchain-host.ts:219`、`toolchain.ts:236`、診断（`diagnostic-evidence.ts:34`、`debug-diagnostics.ts:80`、`execution-source.ts:21`）、記憶の共有 CLI/MCP（`memory/service/index.ts:431`） | 各行 |
| 会話エージェントの最近の会話 | `conversation_utterances`（話者は `user`・`agent` だけ）から組む。session 宛の発言と担当の発言は、印と関係なくここへ書かれない | `utterances.ts:8`、`intake.ts:115`、[会話の入力の仕様](conversation-input-spec-2026-10-26.md) §6.3 |
| 記憶の学習（steward） | 連続性ログの `said` のうち、利用者の言葉だけを記録の根拠にする。`by: specialist`・`by: host` は読まない。文脈に残すのは利用者の言葉の直前の `agent` の発言2件まで | `steward/service/steps/shared.ts:55-72` |
| 担当が会話へ戻した発言 | その発言だけ印を外し、会話エージェントの未処理の発言に戻す。session は `suspended`／`ended`／`closing` になる | `specialist-settle.ts:84` の `forwardToMain` |
| 担当の作業の終了の知らせ | `## State` に「担当との作業 …終了（理由）」を一度だけ出す。中断中は「…保留中（未保存…）」を毎回出す | `state-text.ts:85-116`、`repository/specialist.ts:331` |
| 専門担当の記憶 | 今の session の経過だけ。`read_memory`・`read_history` は無い。経過は発言の本文を印を見ずに読む。直前の会話は `conversationHandoff` 指定時に、handover の記録がある session だけ最大16KB（毎ターン） | `specialist-memory.ts:120`、`specialist-handoff-context.ts:25`、`specialist-turn-prompt.ts:127` |
| 読む道具の実装 | 会話エージェントの `ExecutorContext` に結び付く（記憶の窓・短い参照・`acted`・読んだ出所の run への記録・採用時の `memory_stale` 検査） | `executor-read.ts:222-262,520-603`、`generation-settle.ts:182-215`、`memory-window.ts:21` |
| 画面の報告 | Web が変化時と30秒ごとに `PUT /api/conversations/:id/screen` で送る（90秒で失効）。発言時の画面は run の `viewing.screen` に残る。`null` は Web が明示した「画面なし」、省略は未観測（このとき受付は最新の報告を使う） | `screen-presence.ts`、`intake.ts:109-112`、`contracts/specialist.ts:152-157` |
| 発言の宛先 | active な session があればそこへ。Web は送信時に見えていた宛先（`addressee`）を送り、受付は現在の宛先と違えば保存せず `addressee_changed` で拒む（黙って別のエージェントへ行かない） | `intake.ts:196-202`、`specialist-intake.ts:55`、`web/src/workspace/chat-send.ts:42` |
| 未保存の切替 | `pendingSwitch` は会話エージェントが利用者に尋ね、次の回で `resolveUnsaved:"discard"` を付けて道具を呼ぶ2回の推論が前提。未保存で中断中の session は `park` して後で `resume` できる | `specialist-start.ts:93-115,240-300` |
| adapter に渡る画面 | `ScreenReport` は `{ phase, contentRevision }` だけで、会話も session も渡らない。parametric3d は `screenFactsInTransaction` を実装していない | `tool-runtime/contracts/adapters.ts:241,376` |
| 3D画面の下書き | scope 全体の最新の work を表示する（会話を区別しない） | `parametric3d/service/index.ts` の `studioInTransaction`、`shared.ts` の `scope` |
| 3D担当の道具 | `doc.write`・`doc.edit` だけ（binding の `tools: []`） | `parametric3d.bundle.json` |
| 3Dの保存 | プロジェクトはスクリプト1本で、保存は上書き。名前変更でも `saved_revision` が進む | `parametric3d/repository/index.ts`、`service/projects.ts` |
| Forma の読み取り | `eval --strict --scene --json` の `parts` と `warnings` を読む。`section()`・`clearance()` の結果は `--critique` なしでも JSON の `text` に `query:` 行で返るが読んでいない。`--critique` を付けると `lint.contacts`（`kind`: `FlushContact`・`Intersecting`・`NearGap`）と `lint.findings`（`code`・`message`・`part`・`severity`）が返る。離れた部品には何も返らない（`DISJOINT` は出ない）。`radial()` の4本は1部品で `FLOATING_SHELL`（`warn`）が出る（2026-12-09 に `forma-3d@0.4.5` で実測） | `parametric3d/service/forma.ts` |

## 3. 共有と分離の規則

| 層 | 共有／分離 | 中身 |
| --- | --- | --- |
| 個人の記憶（好み・事実） | 全エージェントで共有 | session 中の利用者の言葉も記憶（steward）と World が学ぶ。専門担当も `read_memory`・`read_history` で読む |
| やりとりの経過（作業の記録） | 引き継がない | 会話エージェントの最近の会話（`conversation_utterances`）には入れない。必要になったときだけ `read_history` などで読める（作業名付きの話者で出る） |
| やりきった結果（保存した成果） | 会話エージェントへ引き継ぐ | 保存のたびに記憶へ結果を記録し（§4.3）、全エージェントが普段の記憶として知る。成果物は資源（`parametric3d.model`）として読む道具で引ける |
| 道具・手順・作業文書 | 担当ごとに分離 | 3D担当だけが `model.forma` を編集する。会話エージェントの入力は増やさない |
| 今の発言を処理する者 | 1人だけ | session が受けた発言に、会話エージェントは反応しない（二重の返事を防ぐ） |
| 忘却 | 全エージェントで共通 | 忘れた発言・記録は、どのエージェントの入力・読む道具・担当の経過からも消える（§4.6） |

## 4. 共通基盤の変更（session 型の担当すべて）

### 4.1 「処理の宛先」と「記憶からの除外」を分ける

新しい発言には `specialist_dialogue` の印を付けない。代わりに dialogue が **message 単位** の宛先の記録を持つ。

| 単位 | 内容 |
| --- | --- |
| 表 | `dialogue_session_messages`（`message_id` 主キー・`session_id`・`toolchain_id`・`kind`）。`kind` は `input`（session 宛になった利用者の発言）か `answer`（`appendSpecialistAnswer` が足した担当の発言）。新しい migration で足す |
| 書く時点 | 今 `blockSpecialistMessages` を呼んでいる3か所（受付 `intake.ts:296`、引継ぎ `specialist-start.ts:131`、担当の返事 `specialist-settle.ts:66`）で、印の代わりに行を書く。handover の回の予告（「〜に頼みます。」）は会話エージェントの発言なので書かない |
| 消す時点 | `forwardToMain` で会話エージェントへ戻した発言の行を消す（今の印外しと同じ位置） |
| 公開操作 | `sessionMessagesInTransaction(db, messageIds) → Map<messageId, { toolchainId, title, kind }>`。他の domain・application へは application の配線で port として渡す（下位 domain が dialogue を参照しない） |

読み手ごとの扱い:

| 読み手 | session 宛の発言（`input`） | 担当の発言（`answer`） | 変更 |
| --- | --- | --- | --- |
| agency の反応の起点（`always-on-feed.ts` の `wordsOf`、`always-on-runtime.ts` の `readUserMessageText`） | 入れない | 入れない | 記憶の印の代わりに `sessionMessagesInTransaction` で外す（結果は今と同じ） |
| agency の記録・参照（`input.ts:236`、`always-on-ports.ts:367,454`、`always-on-flow.ts:134`、`reply-note-search.ts:91`、`always-on-recall.ts`） | 変化なし | 変化なし | agency は session の発言を観測しないので、これらが参照することはない。変更しない |
| 会話エージェントの最近の会話（`conversation_utterances`） | 入れない（今と同じ） | 入れない（今と同じ） | 変更しない。session の結果は §4.3 の `## State` の行で伝える |
| `read_history`・`read_runs`・要約（`summary-format.ts`） | 入れる | 入れる。話者はエージェント名に作業名を付ける（例: `Eumenes（3Dモデリング）`、§4.8） | 話者の表示を role だけの判定（今は `"利用者" : "Eumenes"`）から `sessionMessagesInTransaction` を使う判定に替える |
| Live 音声の履歴・調べもの担当の会話履歴 | 入れる | 入れる。話者は上と同じ | 同上（今は role だけで判定している） |
| 記憶の学習（steward） | 入れる（利用者の言葉なので記録の根拠になる） | 根拠にはしない。直前の文脈としては `agent` と同じく最大2件まで読む | `steward/service/steps/shared.ts` の `by === "specialist"` の除外を、文脈としての読みだけ許す形に変える |
| World の抽出 | 入れる | 入れない（利用者の言葉だけ） | 印が無くなることで入る。担当の発言を外すため、World に `sessionMessagesInTransaction` を port で渡す |
| task の出所検査・`toolchain-host`・`toolchain.ts` の参照 | 入れる | 入れる | 印が無くなることで入る。変更しない |
| 診断（`diagnostic-evidence`・`debug-diagnostics`・`execution-source`） | 入れる | 入れる | 変更しない |
| 記憶の共有 CLI/MCP | 入れる | 入れる | 変更しない |
| 忘却 | 対象 | 対象 | 変更しない（印の `forgotten` は今と同じ） |

- 既に `specialist_dialogue` の印が付いた過去の発言はそのままにする（一斉の再学習を起こさないため）。必要になれば利用者の依頼で別途外す。
- `memory_message_block` の CHECK 制約と `specialist_dialogue` の値は残す（適用済み migration を変えない）。agency の注記メッセージ（`always-on-flow.ts:732`）の印は対象外で、そのまま。
- 記憶ライブラリ（`eumenes-memory`）は変えない。

### 4.2 専門担当が記憶を読む

- 専門担当のターンに `read_memory`・`read_history` を渡す（全 session 型の担当で既定。binding の指定は要らない）。
- 検索と除外の中身は会話エージェントと同じ関数を使う。`executor-read.ts` を「検索と除外（共通）」と「会話エージェントの文脈への結び付け」に分け、専門担当側の結び付けを新しく作る。

| 項目 | 専門担当での扱い |
| --- | --- |
| 読んだ出所の記録 | 読んだ記憶の項目・発言を、専門担当の run の入力に記録する（会話エージェントの `recordAgencyInput` と同じ形）。出所を忘却すると、その返事も忘却の対象になる |
| 採用時の検査 | 担当の返事の採用（`specialist-settle.ts`）で、読んだ出所が読んだ後に除外・忘却されていれば採用せず、ターンをやり直す（会話エージェントの `memory_stale` と同じ規則） |
| 短い参照（`m<n>`） | 出さない（担当は `memory` を呼ばないため） |
| `acted` | 出さない。読んだことは担当の経過（course）の手順に残る |
| 道具の説明 | 会話エージェントの説明は `## Memory`・`今:` の欄を前提にしているので、専門担当用の説明を specialist-turn の文脈に別に持つ |

- 「覚えておいて」「忘れて」は専門担当では扱わず、その発言だけを会話エージェントへ渡す（§4.5）。記憶への書き込みは、今と同じく会話エージェントの `memory` だけが行う。
- この規則は全担当に効かせるため、bundle の profile ではなく host 固定の specialist-turn の文脈に置く。

### 4.3 やりきった結果を会話エージェントへ引き継ぐ

利用者の決定（2026-12-09）: 作業の記録（やりとりの経過）は会話エージェントへ引き継がない。**やりきった結果は会話エージェントが確実に把握する。**

「やりきった結果」は、利用者が保存した成果（3D では保存版）とする。保存されずに終わった下書きは結果ではなく、状態として伝える。

| 経路 | 何を | いつ | 残り方 |
| --- | --- | --- | --- |
| 記憶への結果の記録 | 成果の要約（タイトル・保存版・主な実測・部品・成果物） | 保存のたび、削除したとき | **ずっと残る**。記憶の個人的な事実として、会話エージェントにも全担当にも普段の記憶（`## Memory`・`read_memory`）で出る |
| `## State` の担当の作業の行 | 作業の状態と直近の成果 | 作業中・中断中は毎回、終了は一度だけ | その回の入力だけ |
| 成果物 | `parametric3d.model` | 保存後 | 読む道具で実測を読める |

記憶への結果の記録:

- 記憶に既にある汎用の口 `recordObservedResultInTransaction`（`memory/service/observed-result.ts`。オセロの対局結果で使用中）を使う。記録元 `parametric3d` を記憶の `observedSources`（`application/server-services.ts:206` の `appObservedSources`）に登録する（表示名「3Dモデリングの保存結果」）。
- 呼ぶのは adapter（application 層）で、保存・削除と同じ writer transaction の中で、toolchain host が渡す port（`toolchain-host.ts:253` の `recordObservedResult`）を使う。parametric3d domain は memory を参照しない。
- 結果の id はプロジェクト ID とし、`semanticKey` を `parametric3d.result.<projectId>` で固定する。保存のたびに同じ項目を最新の保存版の内容で更新し、プロジェクトごとに1項目にする。
- 文面は adapter が実測から決まった形で作る（推論しない。200字まで）。

```
3Dモデル「スマホ台座」を保存した（保存版3・外形 80×80×35mm・水密・部品 base, posts）
```

```
3Dモデル「スマホ台座」を削除した（最後の保存版3・外形 80×80×35mm）
```

- 記憶の設定で学習を切っている場合は記録しない（`createObservedResultMemory` の既存の判定）。利用者が忘却を頼めば、他の記憶と同じく消える。

`## State` の担当の作業の行:

- 今の行（`state-text.ts` の `specialistLines`。中断中と終了だけ）に、**作業中** の行を足し、各行の末尾に adapter の hook `session.reportInTransaction(db, workRef): string | null`（port では `workReportInTransaction`）（1行・200字まで。推論しない）の値を付ける。
- hook の値は、作業中・中断中は毎回 adapter から読む。終了の値は work を消す前（`specialist-core.ts:224` の adapter の `end` より前）に同じ writer transaction で取り、session の記録の新しい列 `report` に保存する。`closing`・期限切れなど work を読めない終わり方、hook の無い adapter では値を付けない。
- 新しいメッセージや「作業報告」は作らない（agency の「作業報告: …」メモと混同しないため）。読み上げない。
- 会話エージェントの返事の入力には、この行が `generation-prepare.ts:505` の `stateProjectionInTransaction` で入る（2026-12-09 確認）。agency の自発の回の入力にこの行が入らない場合は、同じ行を dialogue の公開操作で渡す（実装の最初に確かめる）。

```
- 担当との作業 3Dモデリング「スマホ台座」作業中: 下書き 版4・保存版3から変更あり
- 担当との作業 3Dモデリング「スマホ台座」保留中（未保存）: 下書き 版5・保存版3から変更あり
- 担当との作業 3Dモデリング「スマホ台座」終了（returned）: 保存版3・外形 80×80×35mm・水密・a4
```

### 4.4 画面に結び付いた切替

binding の `session` に任意の指定 `screenBound: true` を足す。`bindings.ts` の `session` は `strictObject({ targetSchemaRef })` なので契約の変更になる。値は `SpecialistSet` まで運ぶ。既存の binding revision は変えない。規則は、その toolchain の session が `screenBound` の binding で開かれた場合だけに効く（旧 binding で開いた live session は、終わるまで今の動きのまま）。

判定に使う画面は、送信時の run の `viewing.screen` だけ。後から届いた画面の報告では判定しない。画面と担当は、画面の `artifactRevisionId` と binding の `artifactRevisionId` の一致で結ぶ（`specialist-context.ts:66`）。

| 送信時の `viewing.screen` | 会話の session | 発言の行き先 |
| --- | --- | --- |
| 省略（未観測。CLI・Live 音声・実機器・旧クライアント） | 問わない | 今と同じ（画面で判定しない） |
| `sourceKind` が `notice`・`schedule`、または `toolchainId` 付き（画面のフォーム送信） | 問わない | 今と同じ（session に入らず、return もしない） |
| `screenBound` の担当の画面だが `phase` が `ready` でない | 問わない | 今と同じ |
| `screenBound` の担当の画面・`ready` | その担当の session が active で、対象が画面と同じ | 担当（今と同じ） |
| 同上 | その担当の session が suspended・期限内で、対象が画面と同じ | resume して担当 |
| 同上 | その担当の park 済み session のうち対象が画面と同じもの | resume して担当 |
| 同上 | その担当の session が active で、対象が画面と違う | 今の session を suspend（未保存があれば park）し、画面の対象の session を resume するか新しく開いて担当 |
| 同上 | 上のどれにも当たらない（session なし・期限切れ） | 会話エージェントの推論を経ずに session を開いて担当。画面が保存済みの対象（`viewing.targetRef`）を表示していればそれを対象にし、下書き表示なら対象なし |
| 同上 | 別の担当の session が active | 別の担当を suspend（未保存があれば park。確認はしない。下書きは park で残る）し、上の行と同じく開いて担当 |
| `null`（Web が明示した画面なし）または別の画面 | `screenBound` の担当の session が active | その session を suspend（未保存の有無にかかわらず。経過を残すため）し、発言は会話エージェントへ |
| 上記以外 | — | 今と同じ |

- **画面の対象**: 「対象が画面と同じ」は、work の `savedRef` と `viewing.targetRef` の一致で判定する。画面が下書きを表示している（`targetRef` 無し）ときは、その担当の active・suspended の session を対象が同じとみなす。
- **離れるときは終了せず中断**: `screenBound` の session は、画面から離れても終了せず `suspended` にする。経過（course）が残り、次に画面で話すと resume して続く。後始末は今の期限（`expiresAt`）に任せる。
- **受付の手順**: 宛先の決定（`intake.ts:196`）で上の表を適用する。「開く」行では、run と発言の挿入と `viewing` の保存の後、同じ transaction の中で session を開く。手順は、`openSessionInTransaction`、run の session への結び付け（`setRunSession`）、ターンの開始、`handover` の記録（`source: "screen"`）の順。`startSpecialistSession` の「挿入済みの run から `viewingTargetOf` を読む」前提を、受付で `input.viewing` から対象を渡す形に分ける。
- **宛先の検査**: `addressee` に新しい形 `{ screen: artifactRevisionId }` を足す。Web は `screenBound` の担当の画面を表示している間、宛先表示を「{エージェント名}（3Dモデリング）」（§4.8）にし、この形を送る。受付は上の表を適用した後で検査する。結果の session の toolchain がその画面の担当でなければ `addressee_changed` で拒む。画面なし・別画面で送る発言は、`screenBound` の session を suspend した後の宛先（会話エージェント、`sessionId: null`）と照合する。これは「黙って別のエージェントへ行かない」という不変条件の運用を変える（宛先を画面が決め、Web がそれを表示する）。ContextWindow 仕様 §6.8 の `addresseeMatches` の記述と、Web の宛先表示（`ConversationStatusBar`、`useSpecialistWorkspace`）を改める。
- **複数のタブ・端末**: 判定は送信したタブの画面による。担当の画面のタブと会話だけのタブを交互に使うと、そのたびに suspend と resume が起き、epoch が進む。経過は残るので許容する。
- 画面を開いただけでは session を開かない（推論も起こさない）。
- 「会話に戻る」ボタンは `screenBound` の担当では出さない。会話エージェントと話すには画面を閉じる。画面を開いたままの関係ない発言は §4.5 で会話エージェントへ渡る。
- 画面起点の session には会話の直前の流れ（handoff context）を渡さない。必要な流れは担当が `read_history` で読む。そのため3D担当の binding には `conversationHandoff` を付けない（付けると、未保存の中断中の session を確認なしで park する副作用と、毎ターン最大16KBの入力が加わる）。

### 4.5 1発言だけ会話エージェントへ渡す

- 担当が「記憶への書き込み・忘却の依頼」と判断した発言（全 session 型）と、`screenBound` の担当が「関係ない」と判断した発言は、**その発言だけ** を会話エージェントへ渡し、session は active のまま残す。
- `screenBound` でない担当の「関係ない」発言は、今と同じ return（中断または終了）と会話への引継ぎ。
- `forwardToMain` に、session の状態を変えない形（`state: "active"`）を足す。この形では次の3点を守る。
  - その run の宛先の記録（§4.1）を消し、`setRunSession(null)` を行う。発言は会話エージェントの未処理の発言に戻す（今と同じ）。
  - 後ろに並んだ session 宛の発言は会話へ流さない（今の `specialist-settle.ts:287-292` の処理を、この形では行わない）。
  - 担当のターンを終える。`activeRunId` を外し、待っている次の session 宛の run がターンを取る。
- 判断の規則（いつ渡すか）は host 固定の specialist-turn の文脈に置く。`bun run context:build` を行い、固定入力の大きさの記録（`fixed-input-size.json`）を更新する。
- 渡すたびに、担当の推論が1回余分にかかる。

### 4.6 担当の経過にも忘却を効かせる

- 担当の経過（`specialist-memory.ts` の `sessionCourse`）と handover の依頼文の写し（session の記録、最大8,000字）は、今は印を見ずに発言の本文を読む。
- 経過を組むとき、記憶が除外・忘却した発言（`blockedMessageIdsInTransaction`・`withheldMessagesInTransaction`）の本文を出さず、「（忘れた発言）」に置き換える。依頼文の写しも同じ判定で読む時点で置き換える。

### 4.7 画面の選択を担当へ伝え、画面の下書きを会話ごとにする

| 項目 | 規則 |
| --- | --- |
| 画面の報告 | `screenObservationSchema` に任意の `focus` を足す。型は識別子（`^[A-Za-z0-9_]{1,64}$`）で、自由文は入れない。run の `viewing` として SQLite に残る。ログには出さない（logger の許可欄に入れない） |
| adapter の契約 | adapter に渡す `ScreenReport` に `focus` と、会話の文脈（`conversationId` と、その会話の live session の `workRef`）を足す。`screenFactsInTransaction(tx, screen)` は、`focus` を work の状態と照合できたときだけ事実の行を返す |
| 担当の入力 | 専門担当のターンの入力に、送信時の画面の事実の行を入れる（会話エージェントには既に入っている） |
| 画面の下書き | 3D画面の source に `paramsSchemaRef` で `{ conversationId }` を渡す。adapter（application 層）が dialogue の port でその会話の live session を引き、その session の work を返す。parametric3d domain は dialogue を参照しない。これで「scope 内の最新 work」による会話間の下書きの混線が無くなる |

```
- 画面で選択中の部品: post_1（size=[6, 6, 30]）
```

選択の単位は Forma の部品（名前）。`radial()` で作った4本は1部品なので1本だけは選べない。個別に指す見込みのある部品は別名の部品にする規則を SKILL に置く（§5.1）。

### 4.8 同じエージェントに見せる（人格の共有）

利用者の決定（2026-12-09）: 専門担当も、利用者から見て会話エージェントと同じエージェントに見えるようにする。

| 項目 | 規則 |
| --- | --- |
| 人格 | 専門担当の system に、会話エージェントと同じ設定（エージェント名・人格・利用者の呼び方）から作る人格の段と、話し方の規則（会話エージェントの `Speaking` と同じ本文）を入れる。担当ごとに違うのは道具と手順（profile・SKILL）だけ |
| profile の書き方 | 専門担当の profile は「あなたは〇〇の専門担当です」ではなく、「今は〇〇の作業をしている」という作業の説明として書く（3D の profile@2 から） |
| 宛先の表示 | Web の宛先表示を「{エージェント名}（3Dモデリング）」にする。担当名だけの表示はしない |
| 読む道具の話者 | `read_history` などの話者は、利用者には同じエージェントとして見せ、入力の中では作業名を付ける（例: `Eumenes（3Dモデリング）`） |
| 声 | 今と同じく同じ読み上げ設定（担当専用の声は作らない） |
| 感情 | 対象外。専門担当の出力に感情の欄は足さない（表情は今と同じ） |

人格の段と話し方の規則は host 固定の specialist-turn の文脈に置く。増える入力は担当1ターンあたり約250〜400 tokens（`Speaking` は227 tokens）。

### 4.9 自発行動の範囲

利用者の決定（2026-12-09）: 専用の作業の中で自分から提案するのはよい。頼まれていない改修を勝手に入れることは抑える。

| 誰が | してよいこと | しないこと | 担保 |
| --- | --- | --- | --- |
| 専門担当（利用者の発言への返事の中で） | 頼まれていない改善を **提案** する（1回の返事で1つまで。理由を一言付ける） | 頼まれていない部位・数値の変更。提案は利用者が同意してから行う | profile・SKILL の規則（3D は @2） |
| 専門担当（host の観測の回。画面での操作など） | 観測の説明・質問・提案 | 文書の編集・操作 | 既存。この回は返事だけに限られている（`specialist-prompt.ts:48` の `replyOnly`） |
| 会話エージェントの自発の回（`screenBound` の担当の session が active な間） | その作業への提案を話す | 作業の操作。担当への依頼 | 操作は既存の仕組みで出来ない（parametric3d の操作に `autonomy` の宣言が無い。`delegate` は利用者の発言に答える回だけ）。話題は agency の文脈に規則「専用の作業の最中に自分から話すときは、その作業への提案に限る」を足し、作業中の `## State` の行（§4.3）で作業を知らせる |
| 会話エージェントの背景の作業（調べもの・目標の思考） | 今と同じ | — | 変更しない。`screenBound` の担当は `agentLabel: "Collaboration"` を宣言せず、背景の作業を止めない（markdown・共同作業の担当は今のまま止まる） |

agency の文脈の変更後に `bun run context:build` を行い、`fixed-input-size.json` の記録を更新する。

## 5. 3D担当の変更

### 5.1 実測ブロックの拡張

評価に `--critique` を足す（追加の時間は約0.03秒で、測定誤差の範囲）。実測ブロックに足す行は次のとおり。

| 行 | 出所 | 上限 |
| --- | --- | --- |
| `query:` | JSON の `text` の `query:` で始まる行をそのまま（1行200字で切る） | 16行 |
| `contact:` | `lint.contacts` の `a`・`b`・`kind`・`min_distance`。`kind` は JSON の値（`FlushContact`・`Intersecting`・`NearGap`）をそのまま書く | 16行 |
| `isolated:` | 部品が2つ以上あり、どの `lint.contacts` にも現れない部品を host が列挙する（Forma は離れた部品を何も返さないため） | 1行 |
| `finding:` | `lint.findings` の `severity`・`code`・`part`・`message`（200字で切る） | 8行 |

2026-12-09 の実測（台座＋`radial()` の支柱4本＋離れたランプ）をこの形に直したもの:

```
# [inspect] base: size=[80, 80, 5] volume=25092.388 watertight=true tris=252
# [inspect] lamp: size=[6, 6, 6] volume=216 watertight=true tris=12
# [inspect] posts: size=[56, 56, 30] volume=4320 watertight=true tris=48
# [inspect] query: section(base, z=2.500): loops=1 area=5018.4776 perim=251.2265 xy=[-40.000,-40.000]..[40.000,40.000] size=[80.000,80.000]
# [inspect] query: clearance(base, posts): INTERSECTING (min_dist=0.0000, aabb_gap=[-68.000,-68.000,0.000])
# [inspect] contact: base<->posts kind=FlushContact min_distance=0
# [inspect] isolated: lamp
# [inspect] finding: warn FLOATING_SHELL posts: 4 disconnected shells in one part (overlap/union or split into named parts)
```

SKILL（@2）に足す規則:

- 溝幅・穴径などの内側の寸法は、スクリプトに `section()` を書いて `query:` 行で確かめる。部品間の距離は `clearance()` で確かめる。
- 部品の接し方は `contact:` 行と `isolated:` 行だけで判断する。`clearance()` は面で接していても `INTERSECTING` と返すので、接触の判断には使わない。`isolated:` に挙がった部品（浮き）と、`kind=Intersecting`（めり込み）がある形は完了と言わない。
- `finding:` は `severity` が `error` のものを完了の妨げとする。`warn` は返答で触れる。`radial()` の `FLOATING_SHELL` のように意図した分かれ方なら、その旨を返答で示す。
- 配置は `on(base)`・`align(...)` を使う。個別に指す見込みのある部品（支柱の1本など）は別名の部品にする。
- 画面で選択中の部品が示されたら、「これ」はその部品とみなす。
- 既定の寸法が要るときは `read_memory` で利用者の好みを探し、使った値と根拠を返答で示す。過去に作ったモデルの寸法は、記憶の結果の記録（§4.3）から読む。
- 頼まれた部位・数値だけを変える。補強・面取り・逃げなどの改善に気付いたら、変更せずに提案する（1回の返事で1つまで、理由を一言）。利用者が同意してから入れる（§4.9）。
- 記憶への書き込み・忘却の依頼と、関係ない発言は会話エージェントへ渡す（§4.5。@1 の「通常担当へ戻す・下書きは保留される」の規則を置き換える）。

profile（@2）は「パラメトリック3Dモデリングの専門担当です」という別人の名乗りをやめ、「今は寸法のある3Dモデルを Forma で作る作業をしている」という作業の説明にする（§4.8）。

### 5.2 保存版の履歴

用語: **保存版**（保存のたびに1つ増える番号 `version`）と **下書きの版**（`draft_revision`）を区別する。名前変更は `saved_revision`（照合用）を進めるが、保存版は作らない。

| 単位 | 規則 |
| --- | --- |
| 保存 | 表 `parametric3d_versions`（`project_id`・`version`・`title`・`script`・`inspect_json`・`created_at`、主キー `project_id`＋`version`）を足す。新しい migration で足し、適用済みのものは変えない。保存のたびに保存版を1つ足し、保存版は消さない。件数の上限は設けない（スクリプトは1件64KiB以下） |
| 既存のプロジェクト | 同じ migration で、各プロジェクトの現在のスクリプトを保存版1として入れる |
| 削除 | プロジェクトを削除するとき、保存版も同じ transaction で消す（削除は利用者が画面で確認した操作だけ） |
| 担当の入力 | ターンの入力に保存版の一覧（最新10件: 保存版・日時・タイトル・外形）を入れる |
| 担当の道具 | `parametric3d.restore-version`（操作 `parametric3d.restore`、入力 `{ version, discardDraft? }`）。指定の保存版のスクリプトと実測を、下書きの新しい版にする。結果として新しい下書きの版を返し、同じターンの後続の `doc.edit` はその版を基にする。下書きに未保存の変更があれば `work_unsaved` で拒み、担当が利用者に確かめて `discardDraft: true` で呼び直す。下書きに保存済みプロジェクトが無ければ `no_versions` |
| 画面 | 側面に保存版の一覧。「この保存版を表示」は表示だけで、source の params（`{ conversationId, version }`）で読む。「この保存版に戻す」は `effect:"write"` の登録 action で、担当のターン中は今の規則どおり `generation_in_progress` で拒み、画面に「担当の作業が終わってから戻せます」と出す |
| 書き出し | `GET /api/parametric3d/projects/:id/content?format=&version=` で保存版を指定できる。省略時は最新 |

### 5.3 bundle の改訂

既存の revision は変えず、新しい revision を足す。

| 定義 | 内容 |
| --- | --- |
| `tool:parametric3d.restore-version@1` | 担当の道具 `parametric3d.restore-version` の定義（新設） |
| `schema:parametric3d-restore@1`（`builtin:parametric3dRestoreVersion`） | `{ version: integer ≥1, discardDraft?: boolean }` |
| `binding:parametric3d.studio@2` | `session.screenBound: true`。`tools` に `parametric3d.restore-version`（`operationId: parametric3d.restore`、上の schema）。`conversationHandoff` は付けない（§4.4） |
| `artifact:parametric3d.workspace@2` | source の `paramsSchemaRef`（`{ conversationId, version? }`）、action の「この保存版に戻す」（`parametric3d-restore`、操作 `parametric3d.screen-restore`、`effect:"write"`）と「この保存版を表示」（`effect:"local"`）、それぞれの schema と inputAdapter |
| `profile:parametric3d.studio@2`・`skill:parametric3d.studio@2` | §4.2・§4.5・§4.8・§4.9・§5.1・§5.2 の規則 |
| `package:parametric3d.studio@2` | 上の profile・skill と `toolRevisionIds: [tool:parametric3d.restore-version@1]` |
| `toolchain:parametric3d.studio@2` | 上の package・binding・artifact を参照 |
| adapter | `describe().operations` に `parametric3d.restore`（effect `write`）、`inputAdapters` に `input:parametric3d.restore@1`、`screenFactsInTransaction`、`session.reportInTransaction`。保存・削除の操作で `recordObservedResult` を呼ぶ（§4.3）。`agentLabel` は宣言しない（§4.9） |
| 記憶の記録元 | `server-services.ts` の observed sources に `parametric3d`（表示名「3Dモデリングの保存結果」）を足す |

開いたままの @1 の画面は @2 の binding に結び付かない（`artifactRevisionId` が違う）。画面を開き直すと @2 になる。

## 6. この計画が改める既存の仕様と文書

| 文書 | 改める内容 |
| --- | --- |
| [ContextWindow 仕様](context-window-spec-2026-10-24.md) §6.8・§8.1 | session 中の発言の除外を、記憶の印から dialogue の宛先の記録へ移す。`addresseeMatches` の運用（宛先を画面が決める）。1発言だけ渡す形 |
| [会話の入力の仕様](conversation-input-spec-2026-10-26.md) §6.3 | 変更しない（担当の発言は `conversation_utterances` に入れない）ことを明記する |
| [サブエージェントの二つの型](.archived/subagent-task-and-session-agents-design-2026-10-18.md) §8 | 協働型の記憶に、共有の記憶を読む道具と忘却の反映を足す |
| [Forma パラメトリック3D 設計](.archived/forma-parametric3d-toolchain-design-2026-12-06.md) §11 | 下書きの混線の残件を解消済みにする |
| `docs/memory.md`（`specialist_dialogue` の説明・結果の記録元）・`docs/dialogue.md`（記憶が止めた発言） | 新しい発言には印を付けないこと、宛先の記録、記録元 `parametric3d` |
| `docs/agency.md` | 会話エージェントが作業の結果を記憶と `## State` で知ること。専用の作業中の自発の発話は提案に限ること |
| `docs/toolchain-extension.md`・`docs/toolchain.md` | `session.screenBound`、`session.reportInTransaction`、結果の記憶への記録、画面の `focus`、専門担当の読む道具・人格の共有・提案の規則 |
| `docs/parametric3d.md`・README 機能表 | 画面での切替、実測ブロックの新しい行、保存版の履歴と復元 |

## 7. 対象外

- 専門担当へのプレビュー画像の入力（専門担当の入力は文字だけ。数値・接触・断面で足りなければ別途）
- Google model-viewer・AR
- 過去の発言に付いた `specialist_dialogue` の印の解除
- 担当の発言を会話エージェントの最近の会話（`conversation_utterances`）へ入れること
- Forma の WASM 組込み（GPL のため CLI の別プロセス方式を維持）
- 会話エージェントへの3Dの道具の追加

## 8. 段階と検証

| 段階 | 内容 | 検証 |
| --- | --- | --- |
| 記憶の共有・結果の引継ぎ | §4.1〜§4.3・§4.6 | `bun run verify -- --domain dialogue --domain memory --domain steward --domain world --domain conversation --domain continuity --domain live-voice --domain web-research --domain application`。固定試験は下の表 |
| 画面に結び付いた切替 | §4.4・§4.5・§4.7 | §4.4 の表の行ごとの固定試験（dialogue）、宛先の検査（`addressee` の新しい形と `addressee_changed`）、`forwardToMain` の `active` 形（後ろの発言が流れない・次の run がターンを取る）、Web の画面の報告に `focus` が載る試験、Web の宛先表示 |
| 3D担当の拡張 | §5 | `bun run toolchain:bundle -- check`、`bun run verify -- --domain parametric3d --domain capabilities`、実 Forma CLI で `query:`・`contact:`・`isolated:`・`finding:` 行の生成、保存版の保存・migration での保存版1の投入・復元・削除の固定試験、DesignSystem 部品試験 |
| 見え方と自発行動 | §4.8・§4.9 | 専門担当の system に人格の段と話し方の規則が入る試験、Web の宛先表示が「{エージェント名}（作業名）」になる試験、`screenBound` の session 中も agency の背景の作業が止まらない試験 |
| 文脈と大きさ | specialist-turn と agency の文脈の変更 | `bun run context:build`、`fixed-input-size.json` の記録の更新 |
| 実会話の受入 | §1 の完了条件 | 画面を使わない場面は CLI 対話モード（`chat --json --conversation <検証用ID>`。画面は未観測なので今と同じ振り分けになる）、画面の場面（切替・選択・保存版）は Web で確認する。固定試験と分けて記録する |

記憶の共有の固定試験:

| 試験 | 合格の条件 |
| --- | --- |
| 反応しない | session 宛の発言に対して agency の反応が起きない（今と同じ） |
| 読む道具 | session 後の `read_history` に session 中の発言が作業名付きの話者（例: `Eumenes（3Dモデリング）`）で出る |
| 学習 | steward が session 中の利用者の言葉から記録を作る。担当の発言は根拠にならない |
| 予告 | handover の回の予告は宛先の記録に入らない |
| 戻した発言 | `forwardToMain` で戻した発言は宛先の記録から消え、会話エージェントの未処理の発言になる |
| 担当の読む道具 | 同じ問い合わせに対して、担当の `read_memory` は会話エージェントと同じ記憶の項目を返す（短い参照と `## Memory` 由来の除外の違いを除く） |
| 採用時の検査 | 担当が読んだ記憶を採用前に忘却すると、その返事は採用されずやり直しになる |
| 経過の忘却 | 忘れた発言は担当の経過で「（忘れた発言）」になる |
| State の行 | 作業中・中断・終了の行に `session.reportInTransaction` の値が付き、終了の行は一度だけ出る |
| 結果の記録 | 保存で記憶に `parametric3d.result.<projectId>` の項目ができ、再保存で同じ項目が最新の保存版の内容になる。削除で「削除した」の文面になる。記憶の学習を切っていれば記録されない |
| 結果を会話が知る | 保存後の別の会話の回で、会話エージェントの `## Memory`（または `read_memory`）に結果の記録が出る |

完了条件のうち記憶を前提にする場面（「いつもの壁厚」）は、記憶に壁厚の項目を入れた状態から始める。fixture では項目を事前に入れ、実会話では先に別の会話で好みを伝えておく。

開発環境への反映は `bun run dev:apply` で行う。

## 9. 決めたこと

利用者の決定（2026-12-09）は §1 の表。以下は計画の中で決めた点。

| 論点 | 決定 | 理由 |
| --- | --- | --- |
| 担当の発言を会話エージェントの最近の会話へ入れるか | 入れない（作業の記録は引き継がない）。結果は記憶の結果の記録と `## State` の行で伝える | 利用者の決定に沿う。`conversation_utterances` と会話の入力の仕様を変えずに済み、会話エージェントの入力が増えない |
| やりきった結果の残し方 | 保存のたびに既存の `recordObservedResultInTransaction` で記憶へ記録し、プロジェクトごとに1項目を最新に保つ | 一度しか出ない `## State` の行だけでは後日の会話で分からない。記憶なら全エージェントが普段の記憶として知る。新しい仕組みを作らず、オセロで使っている口を使う |
| 「やりきった」の範囲 | 利用者が保存した成果だけ。保存されずに終わった下書きは結果として記録しない | 結果の記憶に試作の途中を混ぜない |
| 「作業報告」メッセージを作るか | 作らない。既存の `## State` の担当の作業の行に結果を足す | agency の「作業報告」メモとの混同と、画面の開閉のたびの重複を避ける |
| 会話エージェントの自発の発話 | `screenBound` の作業中は、その作業への提案に限る。背景の作業（調べもの・目標）は止めない | 利用者の決定（提案はよい・勝手な改修は抑える）。作業の操作は既存の仕組みで自発の回からは出来ない |
| 専門担当の改善の扱い | 提案に留め、1回の返事で1つまで。同意を得てから入れる | 利用者の決定（勝手な改修は抑える） |
| 人格の共有の範囲 | 名前・人格・利用者の呼び方・話し方。感情と声は今のまま | 同じエージェントに見せるのに要る最小限。出力の契約を変えずに済む |
| 画面から離れたとき | 未保存の有無にかかわらず中断（終了しない） | 経過を残し、次に画面で話したときに続けるため |
| 別の担当が未保存で active のとき | 確認せず park する | 下書きは park で残り、失われない。`pendingSwitch` は会話エージェントの推論2回を前提にしていて、画面起点では成立しない |
| 3D担当の `conversationHandoff` | 付けない | 画面起点の session には効かず、park の副作用と毎ターンの入力増がある |
| 「会話に戻る」ボタン | `screenBound` の担当では出さない | 画面を開いている限り担当が受けるため、押しても意味が無い |
| 過去の `specialist_dialogue` の印 | 解除しない | 一斉の再学習を避ける |

## 10. 実装結果（2026-12-09）

実装済み: §4.1〜§4.9 の共通基盤、§5 の3D担当、§6 の文書。主な置き場所:

| 項目 | 置き場所 |
| --- | --- |
| 宛先の記録 | `dialogue/repository/session-messages.ts`（migration `dialogue/0059-session-messages`。session の `report` 列も同じ migration） |
| 画面による宛先 | `dialogue/service/specialist-screen-route.ts`（`routeByScreen`・`listenerOf`）。Web は `web/src/workspace/screen-bound-addressee.ts` |
| 1発言だけ渡す | 出力の `pass`（`specialist-settle.ts` の `settlePass`）。screenBound の `return`（forward）も pass |
| 読む道具と採用時の検査 | `executor-read.ts` の `specialistRead`（読んだ時点の版を控える）、`specialist-settle.ts` の `specialistReadsCurrent`・`retryAfterStaleRead`（1回だけやり直し、2回目は `memory_stale`） |
| 他 domain への読取り | `dialogue/service/session-message-ops.ts` |
| 作業の報告 | port の `workReportInTransaction`（adapter は `session.reportInTransaction`） |

実装時の検証: fixture のみ。`bun check`、size budget（自分の変更分）、`context:check`、fixed-names、`toolchain:bundle check`（parametric3d）、dialogue 試験 1,052 件のうち 1,051 件、選んだ domain の試験 1,899 件のうち 1,897 件、Web の宛先規則 6 件。失敗の2件は他の作業中の変更によるもの（答えの採用の権限、`kakudo` の停止順）。`verify` は他の作業の size budget 超過（`reply-note-search.ts`）で段の途中で止まるため、後続の段を個別に実行した。

追加の検証（同日）:

| 種類 | 内容 | 結果 |
| --- | --- | --- |
| fixture | `dialogue/test/specialist-screen-bound.test.ts` 14件（世界からの除外、選択中の部品が `SCREEN=` に入る、掃除が screenBound の中断中 session を残す ほか）、`application/agency/always-on-screen-work.test.ts` 3件（画面作業の規則とデータ、担当の発言の除外） | 合格 |
| Web 実画面 | `tests/browser/parametric3d-screen.spec.ts`（消音の画面なしブラウザー、固定 backend `scripts/parametric3d-fixture-server.ts`）: 宛先表示「ルリ（パラメトリック3Dモデリング）」、画面で作成、曜日の質問は pass で会話エージェント、画面を閉じると宛先「通常」で担当は保留、戻ると続き | 合格 |
| live（実 LLM、検証用会話 `debug-3d-shared-memory-1209c`） | 画面の発言は担当へ、曜日の質問は pass で会話エージェントが答える、画面の外の発言で suspended と会話エージェント、画面に戻ると同じ session を resume | 合格 |
| live | 下書きの作成 → 保存 → 後の会話で結果を知る | 未確認。担当の `doc.write` 出力が3回中2回、`"text"` の後に余分な `}` が入った不正 JSON（`specialist_invalid_contract`）になり、下書きができない。2026-11-09 から specialist のターンにある状態つき契約（`stateUpdate`）の出力で、この計画の前からの問題 |

検証で見つけて直したもの:

| 見つけたこと | 対応 |
| --- | --- |
| 掃除が、保存済み・未作成の work の suspended の screenBound session を終えていた（§4.4 の「離れても終えず中断」に反する） | 掃除は screenBound の session を期限まで残す。試験を追加 |
| 担当が出力の誤りの指摘を pass し、会話エージェントが Claude Code へ委任した（編集はなく終了） | `screen-bound.context.toml` と `pass` の説明に「この作業への依頼は、誤りの指摘の後も pass にしない」を足した |
| Web で screenBound の画面のタブを閉じると close を送り、session を終えていた | 閉じるのはタブだけにし、次の画面の外の発言で suspend する |

live で見えた、この計画の範囲外のこと: 担当が作る前に確認を重ねる。会話エージェントは `## State` の保留中の行があっても作業を特定できないと答えた（報告の末尾は下書きが無いので空）。

独立レビュー（correctness/security）の指摘と対応:

| 指摘 | 対応 |
| --- | --- |
| 再試行の印 `readRetry` が queue の schema で落ち、2回目の stale で run が queued のまま残る | schema に `readRetry` を足し、enqueue が新規でなければ失敗にする。試験を追加 |
| `read_memory` の項目を読んだ後に忘却しても採用時に検出されない | 読んだ時点の版（stamp）を出所に入れ、採用時に照合する |
| 画面離脱の suspend で、後続の発言の引継ぎが「終了」と伝わる | `forwardQueuedToMain` に状態を渡し「中断」と伝える |
| 宛先の記録の掃除が無い | 意図どおり残す（後日の `read_history` の話者表示に要る。本文は持たない）。`docs/dialogue.md` に明記 |

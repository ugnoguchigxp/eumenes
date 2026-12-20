# 性能予算と測定

代表条件の予算と、再実行可能な測定手順を定義する。予算は現行の実測（単回測定を含む）から置いた暫定値で、超過は直ちに失敗ではなく、再測定と原因の切り分けの合図とする。gate 化は測定が定常化してから別途決める。

## 予算（暫定）

| 条件 | 予算 | 根拠となった実測 |
| --- | --- | --- |
| 音声ターン: 確定 WAV 送信から認識表示まで | 1,500 ms 以内 | 873 ms（2026-10-08、合成 WAV・実 LARM、[acceptance.md](acceptance.md)） |
| 音声ターン: 最初の回答文字まで | 6,000 ms 以内 | 3,925 ms（同上） |
| 音声ターン: 最初の音声取得まで | 6,500 ms 以内 | 4,276 ms（同上） |
| 音声ターン: 回答完成まで | 9,000 ms 以内 | 5,783 ms（同上） |
| LARM 個別疎通: ASR / LLM / TTS | 各 5,000 ms 以内を目安 | ASR 897〜1,356 ms、LLM 3,334〜3,396 ms、TTS 978〜1,446 ms（各1回、[acceptance.md](acceptance.md)） |

文字ターンの初回表示、担当（toolchain）検索の所要には、まだ代表測定が無い。次回の live 測定で実測を取り、予算を追記してから採点対象にする。単回測定は予算の根拠にはするが、達成の証拠にはしない。

## 測定手順

1. LARM 個別疎通: 保存済み接続を使い `bun run verify:live -- --domain larm` を実行する（手順は [verification.md](verification.md)）。ASR・LLM・TTS の所要と出力サイズを記録する。
2. 音声ターン: 合成 WAV を公開 API へ送る既存の受入手順（[acceptance.md](acceptance.md) の streaming 記録と同じ条件）で、認識表示・最初の文字・最初の音声・完成までの ms を記録する。実機器での再生は含まない。
3. 記録は `spec/verification/` に、日付・対象コミット・条件（fixture/live/実機器）を分けて残す。過去の成功記録を現在の達成とは扱わない。

## 保存済みログから会話の基準値を取る

```sh
bun scripts/conversation-performance.ts --since 2026-11-21T08:17:49.629 --until 2026-11-21T08:29:37.567
```

期間は開始を含み、終了を含まない。タイムゾーン省略時は JST。既定の運用ログとローテーション分を読み、受付 `runId` と `jobId` で実行を結ぶ。指定した会話実行だけを集計するには `--run-id <ID>` を繰り返す。`--file` で保存済みのログを指定できる。

完了したジョブについて、受付、生成開始、過去のRouter、最初の `streamed` 本文、先頭音声データ準備、ジョブ終了の区間を集計する。`firstBodyToSettled` は最初の本文から同じジョブの終了まで。各区間は観測件数とミリ秒の p50・p90・最大値を返す。p50 は中央値、p90 は近順位法。取消や途中の実行はジョブ状態の件数に出る。回答の採用と実機器での音声再生は既存の実行記録と機器受入で確認する。[運用ログ](logging.md#応答開始までの時間を調べる2026-10-14追加)

`stageTimingMs` は、指定した会話実行に紐付く区間を component・phase・経路・用途・結果等ごとに p90 の降順で示す。例えば `tool_execution` の `kind=find_toolchain` を `query_embedding` と見比べると、検索のどこで待ったかを絞れる。`larmTimingMs` はLARMの送信後の初回本文と、Providerが報告したprefill・decodeの時間を示す。未観測の区間は集計に現れないか、観測件数0・値 `null` になる。区間には入れ子があるため、個別実行は `--run-id` と [JSONL の照合](logging.md#応答開始までの時間を調べる2026-10-14追加)で追う。

利用量も集計する場合は `--with-usage` を付ける。保存ログの `inference.codex_usage_updated` の試行ごとの最終累計を1回だけ使う。取消や失敗も対象に含め、計数が取れなかった試行は別に数える。`reply` が回答生成、`background` が背景要求、`unlinked` がログで用途を確定できなかった試行。背景と用途未確定の集計は全期間を対象にする。キャッシュ率の分母は入力とキャッシュ読取の両方を観測できた試行。欠測値は `null` で、キャッシュ読取の報告値が0の場合も計数する。

`observedTurns` は観測期間・選択範囲内の受付順で、会話ごとの初回、2回目、3回目以降、会話ID不明を文字と音声に分ける。期間をまたぐ継続は、会話の最初から期間に含めて測る。失敗や未配信も受付件数に含める。時間は完了かつ逐次本文ありの実行、入力と未キャッシュ入力の分布は全試行で入力と読取を取得できた実行を対象にする。`usage` は計測できた試行全体で、読取率は読取合計を対応する入力合計で割る。試行ごとの最初の利用量報告は `firstUsage`、送信からSDKの最初の出力までの時間は `firstSdkOutputMs` で確認する。最初の報告に複数要求分が含まれる場合は分解できない。制御JSONもSDKの出力に含まれるので、利用者に届く本文には `acceptToFirstBodyMs` を使う。音声経路の詳細計測には debug ログが必要。区間時間（`performance.stage` の成功行）・入力区画（`inference.input_sections` など）・利用量（`inference.codex_usage_updated`）も debug で採取した期間のログにだけ残る。

`observedTurns[].cacheByStep` は初回・2回目・3回目以降の各区分内で、SDKの送信記録がある試行を `step`（段階）、`mode`（新規・巻戻し・追記、不明は `null`）、`head`（固定部分の比較結果）、`sameThread`（同一スレッドか）ごとに示します。段階の意味は[呼出し種別の内訳](#呼出し種別ごとの内訳とキャッシュの切れ目)と共通です。

| `head` | 同じ起動・送信元・会話・段階で観測した直前の成功試行との比較 |
| --- | --- |
| `first_seen` | 比較できる先行試行がない。2回目以降に初めて必要になった再判定も該当する |
| `instructions` / `format` | 指示が異なる、または指示は一致するが出力形式が異なる |
| `same` | 送信時の指示と出力形式が一致。可変データの一致やキャッシュの読取は保証しない |
| `unknown` | 段階・識別情報・送信区画の記録が不足 |

`--with-usage` で、試行数 `calls` のうち入力と読取が判明した数 `withCacheCounts`、読取0の数 `zeroReads`、トークン比 `cacheReadShare` を確認できます。計数が全て欠測なら読取0の数と比率は `null` です。条件別の比率を合算するときは読取合計を計測済みの入力合計で割ります。

同じ指示・形式でも、空いている別のスレッドを巻き戻す場合があります。`sameThread` は上表と同じ比較相手と実際の再利用先が一致したかを、起動ごとの連番で照合します。初回や番号のない古い記録では `null` です。`threadIdleMs` は選ばれたスレッドが空いていた時間です。間に別の処理が使った場合、同じ会話の発言間隔とは異なります。

読取ありの `firstSdkOutputWithReadMs` と読取0の `firstSdkOutputZeroReadMs` は、どちらも SDK 送信から最初の出力までの時間です。入力・読取・時間のいずれかが欠測なら両方から除外します。1試行中に複数の生成があれば読取の判別にはその試行の最終累計を使います。同じ段階の `firstUsage` 配下には最初の利用量報告だけを使った同じ指標を載せます。たとえば `firstUsage.zeroReads` が1で `zeroReads` が0なら、最初の報告で読取がなく、同じ試行内の追加生成で読取が発生しています。接続の準備や再試行の待ちも含むため、2群の時間差からキャッシュ単独の効果を推定することはできません。

Codex の `usageUpdates` は、運用ログで利用量の増加を観測した回数と試行数、同じ試行で複数回増えた件数を示す。ログを採取していない期間は `null`。個別のモデル応答の入力、キャッシュ読取、実効ウィンドウは `bun run logs -- --id <runId> --event inference.codex_usage_updated --json` で確認する。

### 呼出し種別ごとの内訳とキャッシュの切れ目

出力の `callKinds` は、LLM呼出しを種別ごとに集計します。種別は会話の返答 `reply`、背景の呼出し（`subjectId` の `background:` に続く語から、数字を含む語と16文字以上の語＝ID・時刻を除いた先頭2語。例 `background:warm`）、用途未確定の `unlinked`。回数の多い順です。

| 項目 | 内容 |
| --- | --- |
| `calls` | 試行の開始（debug）または終了（成功・失敗）行を観測した試行の数。重複は数えない |
| `succeeded`・`failed`・`interrupted`・`unfinished` | `inference.attempt_succeeded`、`inference.attempt_failed`、取消・権限失効・先取り（`reason` が `cancelled`・`permission_revoked`・`larm_preempted`）、期間内に終了行がないもの |
| `usage` | `--with-usage` のときだけ。その種別の試行の入力・キャッシュ読取・未キャッシュ入力などで、`attemptId` で結んだ Codex の利用量。付けない場合と、利用量を持たない経路は `null` か件数0 |
| `inputSections` | `inference.input_sections` を観測した試行の数と、区画の推定トークン合計の平均 |
| `steps` | `reply` の内訳。処理段階ごとの回数、利用量、時間、区画の比較。上位の集計にも同じ試行が含まれる |
| `wirePrefix` | SDKへ実際に送る指示、出力形式、入力の区画を比較。会話ログを分解できたときは重複する全体の `prompt` を除く |
| `prefix.pairs` | 比較できた連続2呼出しの組の数 |
| `prefix.breaks` | 最初に分かれた区画の `label` ごとの `count`、一致していた先頭区画の推定トークンの平均 `meanMatchedTokens`、今回の入力の推定トークンの平均 `meanInputTokens` |

`reply.steps` の `step` は会話中の処理段階です。最初の判定は `intake`、履歴検索後は `intake_history`、修復は `intake_repair`、両方を経た判定は `intake_history_repair` です。機能選択は `feature_selection`、引数の決定は `fill`、本文は `reply`、ツール後の続きは `after_tool`、過去の統合試作は `joint` です。段階が不明な試行は送信区画に `log` があれば `unclassified_log`、その他は `unclassified` に分けます。旧ログはこの中に複数の判定が混在し得ます。順番やハッシュから判定の理由は推測しません。

各段階の `attemptMs` は成功した試行の所要時間です。`attemptToSdkSendMs` は試行開始から最初のSDK送信直前の記録まで、`firstSdkOutputMs` は送信からSDKの最初の文字列までです。送信前後の区間はそれぞれ記録のある試行が対象で、欠測は含めません。判定出力も計時するため、利用者に最初の本文が届く時間は従来どおり `observedTurns` で確認します。キャッシュの実読取率は `usage.cacheReadShare` で確認します。

比較は同じ種別・同じ処理段階・同じ `source`・同じ起動（`bootId`。`hash` の鍵は起動ごとのため、起動をまたぐ組は作りません）のうち、会話は同じ `conversationId` の連続する呼出しどうしで行い、区画の `hash` を先頭から前回と突き合わせます。**成功した呼出しどうしを比べます**（失敗・取消・終了行なしの呼出しは、Provider のキャッシュを作れていない可能性があるため比較に入れません）。`label` が区画名のときは、その区画で最初に違いが出ました。`(appended)` は前回の区画がすべて一致し、今回は後ろに増えただけ、`(identical)` は完全一致、`(shortened)` は前回より短い先頭一致です。`meanMatchedTokens` が `meanInputTokens` に近いほどキャッシュが効く入力で、小さいときは `label` の区画が先頭側で毎回変わっています。トークンは推定値で、Provider の報告値ではありません。ログの `sections` が上限で省略された呼出しは、残った区画までを比べます。記録の形は[運用ログ](logging.md#入力の区画とキャッシュの切れ目2026-11-22追加)。この記録の追加前のログには区画がなく、`inputSections.observed` に数えられません。

## 扱い

- 予算超過が再現する場合は、まず `bun run logs -- --level warn` から runId で対象ターンを追い、入力長・接続状態・モデル側の所要を分ける（[logging.md](logging.md)）。
- 予算値の変更は実測の分布を見て行い、本書と根拠記録を同時に更新する。

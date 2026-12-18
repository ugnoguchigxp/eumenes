# 初出力の計測方法と再集計

[計画](../../llm-first-output-2026-12-18.md)と[結果](README.md)。2026年12月18日、Eumenes `69ab1c0f`、CLI 0.179.0。選択中のモデル・推論強度・接続先は backend の設定読み取り操作で実行ごとに同一性を検査した。通常の利用枠に限定し、Fast は使っていない。

## 自分の環境で再集計する

リポジトリのルートで以下を実行する。実接続、製品 DB、利用者の会話は不要。

```sh
report=spec/verification/llm-first-output-2026-12-18
bun --no-env-file "$report/catalog.ts"
python3 -B "$report/match_events.py"
python3 -B "$report/summarize.py"
```

[集計](summarize.py)は次の資料を読み直す。

| ファイル | 収録内容 |
| --- | --- |
| [inputs.csv](inputs.csv) | 通信しない直列の固定試験。サイズ、見積り、直前と一致した先頭のバイト数 |
| [attempts.csv](attempts.csv) | 発言・段階別の時間と入力・読取・出力。発言時刻、本文、指示、モデル名、識別子の実値、照合用のハッシュを含めていない |
| [requests.csv](requests.csv) | 先行準備・背景を含む全要求。試験内の通番、最初の送信を0とした送信・完了時刻、最初の出力項目までの時間。次に使われた準備のみ利用先の段階名と回を付けた |
| [windows.csv](windows.csv) | 受信イベント3種の集計窓の始点・終点、件数と待ち時間合計。時刻の原点は要求表に同じ |
| [sessions.csv](sessions.csv) | 会話用以外の完了済み実生成、観測した全要求、観測終了までに完了しなかった要求、再試行通知の数 |

### 候補の作り方

W は[採用済みの準備方式](../llm-prewarm-2026-12-18/README.md)。C は検証用コピーで[判定データの組み立て](../../../api/domains/dialogue/service/reply-intake.ts#L87-L114)の launchers だけに[一覧の変換](catalog.ts)を適用した。4行以上の画面一覧を、列名と値の行に分ける。画面名・別名・ID・対応する機能 ID・順序をその都度復元照合する。列名は送信量に含める。判定の出力形式、通常返答の本文生成、自発行動、今回の発言を置く場所は変えない。

[検証用差分](experiment.patch)の前半は、[既存の固定試験](../dialogue-and-agency-2026-12-18/inputs.ts)に対する候補の差し替え。後半は実接続用の候補を示す。**前半だけ**を適用した検証用コピーで旧試験と同じ6条件を再現できる。両方を同時に当てると対照まで変わるので別々に使う。実接続時は変換関数を検証コピー内の同じディレクトリに配置した。開発環境への適用は行っていない。

固定試験用の使い捨てコピーでのみ、次の操作で `inputs.csv` を再現できる。必要な依存関係と生成済みの指示カタログは用意した状態で行う。

```sh
git apply --include='spec/*' spec/verification/llm-first-output-2026-12-18/experiment.patch
bun --no-env-file spec/verification/dialogue-and-agency-2026-12-18/inputs.ts
```

1. 固定試験は空、少数、画面多数、メモ併用、長文、訂正・候補減少の6条件×5発言。両版の判定・本文の総量、推定トークン、先頭一致を検査。別途、行数・任意列の有無を組み合わせた24条件で、同名・異なる表示名・タグに似た値・改行・絵文字・訂正・削除と復元を検査した。
2. 実 CLI とループバックの模擬 WebSocket を使い、[送信検査](../../../scripts/codex-prewarm-capture.ts)の応答に待ち時間を設定。実生成6件、空の先行準備6件。70ms・120ms・220ms の設定に対し、一意に対応付けられた4件は順に70〜71ms・118〜121ms・220〜221ms。残る2件を内訳から外した。[対応付け](match_events.py)の固定検査は欠落・競合・集約・時刻差を含む7件。
3. 実接続は検証用の空 DB と専用ホーム、設定 API で1会話ずつ実行した。通常の背景処理も動作する。先に計測器を確認した1会話5発言は比較に含めない。合言葉の設定、想起、和、倍算、合言葉と倍算結果の再確認という[前回と同じ課題](../llm-prewarm-2026-12-18/README.md#試験方法と再集計)を使用。各組内で発言を揃え、W と C の間で履歴は共有しない。指定語・数値を含むか、判定・本文が各1回か、逐次配信されたかを確認。人間の対話品質や画面選択時のモデルの精度、実機音声の検証は含まない。
4. 奇数組が短文、偶数組は初回8,000バイト超かつ合言葉は1,600文字より後。1・4・6・7組は C を先に実行し、ほかは W が先。完了確認は100ms間隔、その後200ms以上空け、3・4・7・8組ではさらに3秒を追加した。追加間隔は計測開始前の試験条件である。時刻や混雑、生成回答の表現の違いは固定できない。

## 区間の境界

- `sendMs`・`decisionMs`・`bodyMs` は発言受付から各 SDK 送信、[判定からの復帰](../../../api/domains/dialogue/service/routed-turn.ts#L111)、逐次本文の開始まで。本文は各発言の2行に同じ値を記録し、集計では1回だけ数える。発言受付前の待ち、音声認識、ブラウザー描画は含まない。
- `connectMs` は WebSocket の接続時間、`resolveMs` は準備の取得時に待った時間、`userMs` は SDK 送信から本人入力開始通知まで。
- `toRequestMs` は SDK 送信から [CLI の WebSocket 送信通知](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/codex-api/src/endpoint/responses_websocket.rs#L392-L421)まで。`flushMs` は送信処理に関する CLI の計数。0msでも相手に届くまでの通信時間は分からない。
- `itemMs` は[CLI が計測する最初の出力項目までの経過](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/core/src/client.rs#L3485-L3499)。`textMs` は送信通知から最初の SDK テキスト、`completedMs` は同じ通知から CLI の完了イベントまで。判定テキストは非公開。別の時計を突き合わせるためミリ秒単位のずれが生じる。
- `preInferenceMs`、`serverMs`、`turnTotalMs`、`validationMs`、`toolPauseMs` は[時間情報](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/codex-api/src/endpoint/responses_websocket.rs#L1345-L1372)の推論前、サーバー全体、ターン全体、入力検査、ツール待ちの各報告値。区間が重なり得る。サーバー全体には初出力後も含まれる。`calls` と `sampled` はエンジン呼出数と出力側の計数。エンジンの入力報告 `engineInput` と利用量の入力報告 `input` は区別し、読取率は利用量の `read` 合計を `input` 合計で割る。思考の深さは出力トークン数からは判断しない。
- `warmDoneMs` はSDK 送信時刻を0とした準備完了時刻。負数なら SDK 送信前に完了。`prepared` は先行準備したスレッドの取得、`reused` は接続再利用、`continued` は準備応答の参照。`sameSlot` と `sameHeader` は直前と同一スレッド、指示と形式の一致。`prevParts` は直前の同段階の履歴断片数、`sameParts` は今回の先頭から同じキー・値で続いた数。提供側での先頭一致長とは異なる。`activeOther` は生成要求開始時点で他に送信済みで、後に最初の項目と完了を観測できた別の生成の数。未完了・準備・検証プロセス外の負荷は含まない。

### 受信イベントと要求の照合

CLI は[次の受信を待った時間](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/codex-api/src/endpoint/responses_websocket.rs#L1126-L1184)を[受信した種類ごとの集計](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/otel/src/events/session_telemetry.rs#L1074-L1082)に加える。今回の追加計測は検証プロセス内で、OTLP の差分ヒストグラムを40ms設定でループバックへ出し、集計窓と件数、待ちの合計だけを取り出した。実運用にこの出力先は追加していない。

1. 実生成は試行と CLI の送信・完了を同じスレッドと時刻で結び、利用量3項目を照合した。準備・背景は別の要求。各集計窓はスレッドごとに分かれていない。
2. `codex.rate_limits`、`response.created`、`response.output_item.added` の直前の待ちを順に `limitsMs`、`createdMs`、`addedMs` とする。最初の通知は利用枠の情報で、制限に達したことを意味しない。連続する他のイベントがあれば、その待ちは3区間に含まれない。
3. 件数が1の窓だけを使用。送信からの累計と各窓の位置、出力項目時刻から逆算した位置、3区間の和と独立に得た `itemMs` を照合し、許容差を12msとした。出力項目の窓に別要求の初出力が入り得る場合や、同じ計数が複数の候補に合う場合は使わない。`residualMs` は和と `itemMs` の残差。対応付けは時刻からの推定であり、個別イベントに要求 ID が付いているわけではない。
4. 対応が一意にならない要求も応答速度・読取率・2秒達成率の分母に残す。受信待ちを通信、キュー、入力処理、内部推論に割り振ることはできない。[内部の初出力時間の欄](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/otel/src/events/session_telemetry.rs#L1433-L1468)は今回得られなかった。
5. p90 は小さい順で90%の順位を切り上げる。探索的95%区間は8組から組単位で復元抽出し、1万回の C − W の差の百分位を使った。第2発言だけの8対から小さな効果は確定できない。時間帯の異なる前回の値は比較対照に混ぜない。

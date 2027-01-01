# ログの確認

backend の運用ログは Pino で1行1件の JSON にし、標準エラー出力とファイルへ同時に出します。既定は `data/logs/api.jsonl`。DB の場所を変更した場合は、その隣の `logs/api.jsonl` を使います。ログ用の SQLite テーブルは追加しません。

## 普段の調査

```sh
# まず警告・エラーを確認する（直近100件）
bun run logs -- --level warn

# 問題の run ID に関係する処理を時系列で確認する
bun run logs -- --id <run-id> --json

# 同じ行の jobId で、ジョブの開始・保存結果まで確認する
bun run logs -- --id <job-id> --json

# 再現中の新しいログを追う
bun run logs -- --follow

# 時間・処理を絞る。ゾーンなしの時刻(例 2026-10-08T10:00)はJST
bun run logs -- --since 2026-10-08T10:00:00+09:00 --component inference --json

# 時間帯で区切る。開始・終了ともその時刻を含む
bun run logs -- --since 2026-10-08T10:00 --until 2026-10-08T10:30 --level warn
```

閲覧コマンドは現在のファイルと `.1`〜`.4` の世代を古い順に読み、条件に一致する最後の100件を表示します。`--limit 1000` で件数を増やせます（上限10000件）。`--since` と `--until` はISO 8601の時刻で、ゾーンのない時刻はJST、日付だけ（`2026-10-08`）はその日のJST 0時です。どちらも境界の時刻ちょうどの行を含み、単独でも併用でも使えます。時刻として読めない値や、`--since` が `--until` より後の範囲は終了コード2で終わります。`--id` はIDの完全一致で、関連IDを自動で辿る操作ではありません。`--follow` は追加分を毎秒表示し、世代が切り替わっても追従します。壊れた行は件数を stderr に報告し、末尾の未完了行は読み飛ばして、追従時は次回に読み直します。表示の時刻はJST（`+09:00`）で、古いUTC行も同じ形式に直して出します。`--json` の stdout は保存された JSONL のみ（時刻は書かれたまま）なので、そのまま保存・解析できます。

## 追跡に使う項目

| 項目 | 用途 |
| --- | --- |
| `time` / `level` / `component` / `event` | JST(`+09:00`)のISO 8601時刻（例 `2026-10-18T05:15:00.123+09:00`）、重要度、所有する処理、固定のイベント名。JST化前に書かれた古い行は `...Z` のUTCで、読み取り側は文字列ではなく時刻として比較する |
| `bootId` / `pid` / `schemaVersion` | 起動ごとの識別、プロセス、ログ形式の版 |
| `buildCommit` / `buildModified` | backend起動時のGitコミットと作業ツリーの差分の有無。Gitの情報を取得できた場合に記録 |
| `httpRequestId` | HTTP要求ごとにbackendが発行するID。レスポンスの `X-Request-Id` と一致 |
| `requestId` / `runId` / `jobId` | 入力要求、回答処理、ジョブ。`dialogue.accepted` が相互の対応を記録 |
| `taskId` / `invocationId` | 調査担当の親子taskとtool呼出し。`agent.state_changed` のrunId/jobIdと対応させる |
| `timerId` / `operationId` / `notificationId` | タイマー、その操作receipt、終了通知。ラベルや本文は出さない |
| `workTaskId` | 会話より長く保持する委任タスク。`tasks.registered`、`tasks.start_requested`、`tasks.stop_requested` とAPIのtaskIdを対応させる |
| `inferenceId` / `attemptId` / `subjectId` | 推論要求、各試行、その要求を所有するrunや発話。ASR・LLM・TTSと代替先を追う |
| `sessionId` / `utteranceId` / `generation` | 音声セッション、発話、割込みの世代 |
| `status` / `reason` / `durationMs` | 保存後の状態、処理側で定義した理由、処理の所要時間 |
| `errorFrames` | エラーの発生箇所。生のエラーメッセージは保存しない |
| `stepId` / `phase` / `controlSchema` / `controlAction` | 拒否された処理の段階・適用した契約・既知のaction名。未知のaction値は記録しない |
| `repairAttempt` / `status` | 初回は0、修正試行は1。`repair_scheduled` は修正を予約済み、`failed` は処理失敗 |
| `validationPath` / `validationCode` / `expectedType` / `actualType` / `limit` | 違反した契約項目、違反種別、期待型、実際の型、長さや件数の上限・下限。値は記録しない |
| `bytes` / `outputCharacters` / `jsonOffset` | モデル出力のバイト数・文字数。解析器が位置を返した場合のみ、trim後のJSONの文字位置 |
| `issueCount` / `reportedIssueCount` | 検出した違反総数と記録した数。詳細は先頭8件まで |
| `hitCount` / `documentCount` / `failureCount` | 検索候補、取得本文、取得失敗の件数。内容は記録しない |

画面でAPIエラーが出たときは、ブラウザのNetwork欄でレスポンスの `X-Request-Id` を確認し、`bun run logs -- --id <そのID> --json` で検索します。共通clientの `ApiError.requestId` にも入ります。CLIのAPIエラーはこのIDを stderr に表示するので、CLIの `--json` 出力を壊しません。

`inference.attempt_succeeded` や `dialogue.generation_completed` は生成の終了を示します。結果の採用・保存の確定は `queue.settled` の状態、実行記録API、音声の状態で確認します。取消や権限変更で破棄された結果を成功として扱いません。SSEのHTTPログは接続応答の開始までの時間で、接続寿命やブラウザでの再生時間ではありません。

## 案件の相談で受付や操作が失敗したとき

まず `bun run logs -- --level warn --component projects --json` で `projects.consultation_failed` を探します。送信IDは `requestId`、実行の受付後は `runId` でも追えます。`httpRequestId` は個々のHTTP要求に付く別のIDです。

- `phase` は画面の検査、受付、宛先判定、対象の照合、返答、確定、配信の順に `screen`、`stage`、`route`、`inspect`、`answer`、`commit`、`delivery` です。`reason` は内部の固定分類です。`durationMs` は受付処理開始からその時点までの時間です。
- `shape` は相談・選択中・一覧順・名前の参照数をこの順にスラッシュで区切ります。別名もそれぞれ1件に数えるため、案件数とは異なります。宛先が確定した後は `actualType` が選択された参照の内訳、`issueCount` が一致しない参照の数、`expectedType` が同一依頼の重複の有無です。`kind` と `controlAction` は解析後の宛先と相談の扱いです。
- `quote_mismatch` なら指定箇所の原文照合、`excerpt_mismatch` なら要望や更新の抜粋、`basis_changed` なら読取後の前提の変化を調べます。推論の期限超過は同じHTTP要求の推論記録と照合します。会話本文、引用内容、候補名、作業パス、モデルの生出力を診断に追加しません。
- 確定後の配信失敗もあるため、ログの失敗だけで変更の有無を決めません。元の送信IDで受付を照会し、`projectEffect` と実行結果を確認します。

## 調査失敗の原因

`bun run logs -- --id <会話のrunId> --json` で、検索と報告作成を分けて確認します。`agent.tool_failed` は検索・読取りなどの操作の失敗で、`reason` に `web_timeout` などの理由を残します。続く `agent.tool_completed` があれば再取得は成功しています。同じ行の `operationId` はWeb取得のrunId、`jobId` はWeb取得のjobIdです。これらで絞ると、`web.failed` の失敗理由と `web.completed` の取得件数を確認できます。`queue.settled.reason` にも保存された失敗理由を残します。会話runとWeb取得runのIDを混同しないでください。

`agent.control_rejected` はモデル出力を採用できなかった理由です。`control_non_text`、`control_empty_output`、`control_markdown_fence`、`control_output_too_large`、`control_json_syntax`、`control_schema_invalid` を区別します。構文エラーでは `validationCode` に `unexpected_end`（途中で終了）、`expected_object_end`（閉じ波括弧が必要）、`expected_property_name` など、解析器から判別できる固定の理由を残します。出力が長いことだけを理由に、トークン上限による切断とは断定しません。

契約違反の詳細は同じ `stepId` の `agent.control_validation_issue` に記録します。例えば `validationPath=report.summary / validationCode=invalid_type / expectedType=string / actualType=undefined` は、報告のsummaryが欠けていたことを示します。`arguments.url` なら読取りtoolのURL引数です。報告の根拠では `unknown_source`（取得していないsourceId）、`quote_mismatch`（引用が取得本文に一致しない）を区別します。`repairAttempt=0` と `status=repair_scheduled` の後、別stepの `repairAttempt=1` と `status=failed` があれば修正試行も失敗したと分かります。`stepId` 自体でも閲覧を絞れます。

これらの拒否ログはtransactionの確定を確認してから出します。取消後の古い結果やrollbackした拒否を確定済みの失敗として記録しません。契約にある項目名、配列の位置、型、数値の制約だけを出し、未知の項目名は `unknown` に置換します。Zodのmessage・未知のキー・モデルの値・検索語・本文・引用・エラーの生メッセージは出しません。過去に省略された診断情報を、この変更で復元することはできません。

制御出力の修正時は、確定した直前stepの診断だけをモデルにも渡します。契約の項目名・型・固定の理由だけを渡し、値や生応答は渡しません。成功した次の操作まで古い診断を引き継ぎません。

本文取得が安全検査で拒否された場合は、同じWeb run/jobに `web.acquisition_rejected` を記録します。`reason=SEGMENT_COUNT_LIMIT` は検査対象の件数上限、`CHARACTER_BUDGET_LIMIT` は検査文字数上限、`INSPECTION_INCOMPLETE` は検査が完了できなかったことを示します。ライブラリが定義した7種類の理由だけを許可し、検出箇所・本文・生メッセージや未知の理由は渡しません。拒否したページの安全検査は省略しません。

音声は `voice.turn_summary` の `runId` で追えます。詳しい経過を記録した場合は同じ ID の `voice.synthesis_started` と `voice.synthesis_completed`、または `voice.synthesis_skipped` を確認します。`reason=auto_speak_disabled` は自動読み上げ設定による省略です。認識・応答・再生の失敗は `voice.input_preparation_failed`、`voice.input_response_failed`、`voice.playback_failed` に理由の符号を残します。再生ボタンや自発発話の読み上げ（`/api/voice/replay/audio`）を画面が停止・割込みで取りやめた場合は、合成の失敗ではないので `voice.replay_cancelled`（info、`reason=cancelled`、HTTP 499）を記録し、`voice.replay_failed`（error）は合成そのものの失敗だけに使います。設定画面の試聴（`/api/voice/sample`）の取りやめも同様に `voice.sample_cancelled`（info、HTTP 499）で、`voice.sample_failed`（error）とは分けます。回答の推論成功と音声合成成功は別です。取消は音声turnのcancel、`voice.session_stopping`、会話runのcancelをHTTPの `X-Request-Id` とsession/utterance/runのIDで追います。セッション停止と次の発話による割込みで進行中の回答が取り消される場合は、LLMの停止障害と区別します。

空の音声認識は `voice.turn_summary` の `reason=empty_transcript` で確認します。本文や音声は記録せず、会話runを作らずに終了します。画面の「マイクを停止」は録音だけを止め、受付済みの推論・検索・読上げを続行します。雑音の検出だけでは割り込まず、新しい認識文の会話runが受け付けられた後に以前の回答を取り消します。明示的な回答中止・権限失効・画面終了時の取消は維持します。

起動時の `capability_revision_conflict` は、`capability.revision_conflict` の `subjectId` で衝突した組込み版を確認します。定義本文や保存済みの内容はログに出しません。保存済みの旧版は保持し、ルール変更を新しいSKILL・packageの版として登録します。最新の版の内容衝突は起動失敗として扱います。

本文の検査予算は4,096区画・2,000,000文字に設定しています。通常の属性やメタデータが多いページも全区画を検査し、命令混入や検査未完了は引き続き拒否します。モデルに提示するtool参照は `web.lookup` などの短い名前です。実行時は現在のtaskに所属する許可へ解決し、内部のUUID・所有者・取消・予算の検査を通します。

## 正常系の出力量

既定は `info`。起動・復旧・終了、テキスト入力の受付、ジョブと推論の終了（確定）を残します。通常音声は1往復に集約します。警告とエラーは終了を待たずに記録します。

成功したGET、画面の注意ポーリング（`POST /api/agency/conversations/:id/attention`）を含むHTTP受付の詳細、音声の細かな状態変化、チャンク生成は `debug` のみ。推論の途中経過も同様で、`inference.attempt_started`、`performance.stage` の成功行、`inference.prepared`、`inference.input_sections`／`input_tail`／`codex_input`、`inference.codex_thread`／`codex_usage_updated`、`inference.agent_tools_offered`／`delivery_selected`、LARMの `provider_claimed`／`provider_readiness`／`provider_first_request`、`agency.llm_call`、`queue.execution_started` は `debug` にだけ残します。試行の開始時刻が要る集計（[性能の集計手順](performance.md#保存済みログから会話の基準値を取る)）は、これらを採取した期間のログに対して行うか、終了行の `durationMs` から開始を復元します。障害再現時は `EUMENES_LOG_LEVEL=debug bun run dev` で起動し直します。警告以上だけを保存したい場合は `EUMENES_LOG_LEVEL=warn` にします。その場合、開始・終了と所要時間による調査材料は残りません。

`inference.codex_first_output` はテキスト会話の返答時に、スレッドを再利用した場合も推論試行ごとに最初の出力を1回 `info` で記録します。音声対話の詳細と返答以外の処理は `debug` です。`attemptId`、`runId` で照合します。`sdkProcessMs` は接続の準備、`sdkThreadMs` はスレッドの取得と巻戻し、`sdkInputMs` は画像対応の確認や入力の組立てなどの送信準備、`durationMs` は `turn/start` 送信から最初の出力通知までの時間です。同じ送信を起点に、受付応答までを `sdkAckMs`、入力の開始通知までを `sdkUserMessageMs`、回答の開始通知までを `sdkAgentMessageMs` で記録します。いずれも `durationMs` に含まれます。初出力までに該当の通知がない項目は省略します。通知は現在のターンと照合できた時点で計測するため、受付より先に届いた通知は受付直後に計上されます。各区間には通信やSDK内の処理も含まれ、モデル単体の推論時間は特定できません。制御用の出力を含むため、利用者に届く本文の開始時刻には `dialogue.first_delta` を使います。

`sqlite.slow_operation` は200ms以上の操作だけを警告します。`phase` が `writer_wait` なら書込みを依頼してから実行に入るまで、`write` なら取引自体、`commit_listeners` なら確定後の通知全体です。`commit_listener` は一つの通知先、`read` と `snapshot` は読取りを表します。通知全体と個別の処理や、その中で行う読取りを二重に足さないでください。`errorFrames` で書込みの依頼元や通知先の登録箇所をたどれます。SQL文、引数、会話本文は残しません。

クラウド経路の日常の選択（`inference.cloud_selected` の `reason=cloud_only`／`cloud_requested`）は `debug` で、ローカル側の失敗を理由にクラウドへ切り替えた場合だけ警告に残します。

繰り返す警告は `warnThrottled` で間引きます。component・イベント・`reason`・`phase` の組ごとに1分に1行までで、次に通した行の `count` に畳み込んだ件数（その行自体を含む）を残します。対象は `agency.llm_call_failed`、`toolchain.query_embedding_failed`／`toolchain.vectors_refresh_failed`、`memory.turn_vectors_refresh_failed` です。失敗そのものの記録（エラー、終了行の理由）は間引きません。

ブラウザの通信・再生の詳細は Console の Verbose（`console.debug`）で確認します。再生報告の送信失敗は警告です。機器側の問題は実機器受入で確認します。

### 音声対話の1往復

`bun run logs -- --event voice.turn_summary --follow` で、再生終了ごとに1行を表示します。以下は表示例です。

```text
音声対話完了 ｜ 録音 4.8秒 ｜ ASR 16ms ｜ LLM 820ms ｜ TTS 340ms ｜ 再生 5.2秒 ｜ 4句 ｜ runId=… ｜ utteranceId=…
```

- `mode=stream` または `wav`。録音長 `audioMs` はプリロールと無音を含み、統合した入力は計測できた長さを足します。区間分割・句の追加・同じ再生報告の再送では行を増やしません。
- `asrMs` は最後の録音終了（WAV は受付）から認識結果の採用までの時間です。`llmMs` は入力確定から会話処理完了までで、ジョブの待機やツール処理を含みます。
- `ttsMs` と `count` は合成が成功した句の所要時間の合計と句数です。`playedCount` は音量が正で再生報告を受理した句数、`playbackMs` はその句のブラウザでの再生時間の合計、`gapMs` は句間の最長無音です。再生時刻を測れない場合は所要時間を省きます。各工程は重なるため足しても全体の経過時間にはなりません。
- `status` に再生済み・完了・取消・中断・失敗の別を残し、`reason` で `interrupted`（割り込み）、`cancel_requested`（取消）、`speech_timeout`（再生準備完了後に再生進捗の報告が90秒途切れたことによる中断、`voice.speech_interrupted`）、`empty_transcript`（認識結果なし）などを区別します。入力の採用前に取り消すと `runId` はありません。テキスト回答など独立した自動読み上げは `voice.speech_summary` を1件記録します。
- `--json` では集計の全項目と相関 ID を確認できます。`bun scripts/voice-latency.ts` も集計を表示します。音声 HTTP の成功、各句、ASR・LLM・TTS の内部工程、音声セッションの開始・終了は `debug` です。既定の設定で保存しなかった詳細は後から取得できません。

## LARM正式計数の診断

`larm.token_count_started`、`larm.token_count_completed`、`larm.token_count_failed`は、生成前の正式計数を記録します。既存のrunId・inferenceId・attemptIdに、実際に選択したclaimの`connectionId`・`leaseExpiresAt`（Unixミリ秒）、送信先の`providerOrigin`・queryを含まない`route`・`requestBytes`を対応させます。本文・画像・credential・要求digestは記録しません。計数失敗時も既存のエラーと再試行方針を維持します。

応答の`status`と、文字種・長さを検査した`X-Request-Id`を`upstreamRequestId`として記録します。拒否本文は最大16 KiB・1秒で読み、既知の固定コードだけを`validationCode`へ残します。未知コードは`unknown`、読取り・JSON解析不能は`unavailable`です。本文やmessageは出しません。`phase`は`transport`・`response_status`・`response_body`・`response_json`・`response_contract`・`input_budget`を区別します。計数成功時の容量超過は`reason=context_budget_exceeded`、計数不能は`chat_token_count_unavailable`です。

応答に契約に合う`bootEpoch`・`configRevision`がある場合だけ保持し、現在値で過去の情報を埋めません。既知のcredentialと同じ値は相関情報からも除外します。主会話と補助接続の対応は`larm.connection_ready`・計数イベント・`larm.connection_released`のconnectionIdで追います。状態確認の失敗にも同じIDとclaimの期限を残します。失敗した会話のエラーレポートにも接続ID・上流要求ID・固定コードを表示します。これらのログは接続先の応答を診断するもので、新しいヘッダーや接続の再確保・自動再送は追加しません。

## LARMの空き待ち

オンデマンド起動の機能（画像・ジャケット画像・音楽/効果音・3D送信・詳細分析・OCR/物体認識・Excalidraw・Docling）は、LARMのメモリ不足の拒否（HTTP 503、`resource_exhausted`、resource `memory`）を受けると失敗せず、30秒ごと（`Retry-After`が長ければそれ、上限5分）に同じ依頼を送り直します。待てるのは最初の拒否から30分までで、呼出元が固定した期限は超えません（[設計](../spec/.archived/larm-capacity-wait-design-2026-11-01.md)）。

| イベント | レベル | 項目 |
| --- | --- | --- |
| `larm.capacity_refused` | info | 空きなしの拒否。`route`（IDを`:id`に置換）・`status`・`larmCode`・`retryAfterMs` |
| `larm.refused` | info | それ以外の拒否。`route`・`status`・`larmCode` |
| `<domain>.capacity_wait_scheduled` | info | 送り直しの予定。`jobId`・`subjectId`・`waitCount`・`waitedMs`・`nextInMs` |
| `<domain>.capacity_wait_expired` | warn | 待てる時間内に空かなかった。`reason=larm_capacity_timeout`・`waitedMs` |

`larmCode`は`^[a-z][a-z0-9_]{0,63}$`に合うLARMのコードだけで、合わないものは`unknown`です。拒否本文・message・Providerの生応答は記録しません。理由コード`larm_capacity_busy`は待たない経路（サービス試用など）での空きなしの拒否、`larm_capacity_timeout`は空き待ちの打ち切りです。待機中の記録は各機能の状態`waiting_capacity`で確認します。

## DBの手動バックアップ

APIが停止している状態で `bun run db:backup` を実行すると、通常のDB所有ロック・適用済みmigrationのチェックサム検証・`PRAGMA integrity_check` を経て、`VACUUM INTO` で取った複製を圧縮し、`eumenes.sqlite3.manual-<時刻>.bak.zst`（権限 `0600`）としてDBの隣に置きます。圧縮に失敗したときは、圧縮前の `.bak` をそのまま残します。保存先は実行結果の `backupPath` です。APIの起動中は所有ロックで拒否され、`db_backup_failed` で終了します。

プロジェクト専用DBへの移行後は、両方の所有ロックを取ってから、同じ時刻を使って `projects.sqlite3.manual-<時刻>.bak.zst` も作ります。`backupPath` と `projectBackupPath` の組を一緒に保管します。専用DBの欠落、組の不一致、未復旧の取引があればバックアップを中止します。[復元手順](operations.md#バックアップからの復元)も参照してください。

起動時のmigration前バックアップ（`pre-migration-`）とは名前が分かれていて、それぞれ最新3件を残し、古いものから消します。長く残したいバックアップは、別の場所へ移してください。未適用migrationは実行しません。

## 保存と取扱い

`EUMENES_LOG_FILE` で保存先を変更できます。空欄は既定の保存先、`-` は stderr のみ。ファイルは10 MiBを超える前に世代を切り替え、現在分と過去4世代を保持します（約50 MiB）。ファイルの権限は `0600`、新規ログディレクトリは `0700`。ファイル保存に失敗した場合は `logging.file_unavailable` を一度 stderr に通知し、stderr出力で継続します。ファイル出力の復旧にはbackendを再起動します。

会話本文、認識結果、音声バイナリ、HTTPヘッダー・query・body、設定、認証情報、Providerの生応答は出力しません。loggerは許可した運用項目だけを通します。IDやエラー発生箇所には運用上の情報があるため、外部へ共有する前には確認してください。ログはローカルの障害調査用で、改ざん防止や永続的な監査証跡を保証するものではありません。長期保存が必要な記録は世代削除前に別途保管します。

## ツールチェーンの選択と手順キャッシュのログ

会話の依頼分類は会話エージェントの`respond`の分析で、選定記録(`analysis_json`)に `kind`・`freshness`・`impact`・`approved` と `next`(answer/report_unavailable)が残ります(依頼の内容は出ません)。担当へ渡した依頼は `dialogue.generation_handed_over`、ツールの構造違反は `dialogue.operation_rejected`(`reason`)です。会話の判断は `dialogue.candidates_selected`(`candidateCount`・`retrieval`=fts/embedding/hybrid/none・`durationMs`、名指しや既定の開発担当が利用できないときは `unavailable`=担当idのカンマ区切り)と `toolchain.selection_recorded`(`selectionId`・`runId`・`decision`・`toolchainId`)、終了は `toolchain.selection_settled`(`runId`・`outcome`・`reason`)に出ます。`web_search` の手順キャッシュは `recipe.saved`・`recipe.suspended`(`recipeId`・`toolchainId`)です。embeddingの失敗は `toolchain.query_embedding_failed`・`toolchain.vectors_refresh_failed`(`warnThrottled` で1分に1回まで、畳んだ件数は `count`)で、その間は全ツールチェーンを提示して会話を続けます。登録できなかったツールチェーンは `toolchain.registration_failed`(`subjectId`・`reason`)です。

専門担当のツールチェーンが時間の設定（bindingの `timeLimits`）を持つと、runを渡した時点で `dialogue.deadline_extended`（`runId`・`toolchainId`・`limitMs`=runの持ち時間）をinfoで残します。専門担当の1ターンが時間切れになると `dialogue.specialist_turn_timeout`（`runId`・`toolchainId`・`limitMs`=効いていた1ターンの上限）をwarnで残します。

専門担当の操作が拒否されると `dialogue.operation_rejected`（`reason=specialist_operation_refused`・`validationCode`）に、操作が返した修正の手がかり `repairHint`（位置と規則名だけ。定義や文言の値は含めない。200文字まで）を残します。UI自由制作の下書きが反映されない原因は、ここから調べます。

専門担当の出力が契約に合わず断られると `dialogue.specialist_output_rejected`（`reason=invalid_contract`・`repairAttempt`）に、断った点 `violations` を残します。欄と違反の種類（`text:invalid_type` など）、長すぎる返答の測った長さ（`text:chars=50/300:sentences=5/2`）、操作に足りない欄・付けてはいけない欄（`invoke:missing=-:unexpected=forward`）だけで、出力の値は含めません（256文字まで）。

出さないもの: 発話・依頼文・候補の説明、手順のsignature・URL・読む箇所、取得本文。これらは `GET /api/toolchain-history/selections?runId=<runId>` と `bun run cli -- toolchain-history show <runId>` で確認します。調査は `bun run logs -- --level warn` で runId を得てから、選択の記録を引きます。

旧「取得先学習(research-routes)」は2026-10-12に廃止しました。`research_routes.*` のイベントは出ません。

## エラーレポート（失敗した会話runの診断）

失敗した回答の「詳細」から、LLM（Claude Codeなど）へ貼れる診断テキストを表示・コピーできます。CLIは `bun run cli run <runId> --error-report`、APIは `GET /api/runs/:id/error-report`（失敗していないrunは409）です。対象は `status=failed` のrunと、調査失敗の固定返答で完了したrun（root taskの `errorCode` が `clarification_required` 以外）と、専門担当の失敗の固定返答で完了したrun（担当のrunで `status=completed` かつ `error` あり。結果の行は `completed / 担当の失敗の固定返答 / {符号}`）です。担当の失敗の知らせを出したときは warn `dialogue.specialist_turn_failed`（`runId`・`reason`＝符号・`toolchainId`・`status`＝`notice`（作業は変えていない）か `updated`（操作は成功済み））を1行出します。

内容は概要（発生時刻（JST）・bootId・結果・失敗した段階）、経過表、最初の失敗、追跡用IDです。失敗のログ行にビルド情報があれば、起動時のコミットの先頭12桁と作業ツリーの差分の有無も確認できます。runIdから辿れるjobId・taskId・operationId等で現在分と過去4世代のログを読み、正常系は段階ごとに集約します。warn以上と `*_rejected`・`*_failed`・`*_validation_issue` は個別の行にし、同じ理由の繰返しは `×N` にまとめます。全体は3,000文字以内で、超える場合は古い正常系から省いて件数を書きます。「参考」は理由コードの固定表（`control_*`・`web_*`・`invalid_control_json` は「調査失敗の原因」、`codex_research_*` は「Codex SDKによる調査の失敗」、`llm_json_*` は「LLM生成JSONの補正と拒否」）で、新しい理由コードを足したら `api/domains/dialogue/service/error-report.ts` の表も更新します。個別失敗行に含める追加項目は同ファイルの許可リスト（`DETAIL_KEYS`）に限ります。

含めるのは許可した運用項目のID・固定コード・型・数値・errorFramesだけです。会話本文・依頼文・認識結果・設定・認証情報・Providerの生応答・モデル出力の値・未知の項目名は出しません。IDやエラー発生箇所が含まれるため、外部へ共有する前に確認してください。ログが保持期間外・無効のときは、runの状態とtaskの失敗コードだけの概要になります。

## ブラウザ履歴のリプレイのログ

画面の「リプレイ」が走らせた実行は2件だけ残します。開始は `browser.replay_started`（info。`subjectId`=リプレイID）、終了は `browser.replay_finished`（info。`subjectId`=リプレイID・`outcome`=completed/failed/cancelled・失敗のとき `reason`=分類コード: `replay_timeout`・`replay_failed`・`browser_disconnected`・`replay_interrupted`・`replay_destination_blocked`）です。履歴との対応は `browser_replays.history_id` で引きます。変数の値、実行したコード、URL、ページの文、MCPの応答本文はログにも台帳にも出しません。再起動で中断した実行は起動時に `replay_interrupted` で失敗として閉じます。中止と時間切れは、実行中のタブを閉じてコードが実際に止まってから（止まらなければMCPの子プロセスを終了してから）`cancelled` / `replay_timeout` として閉じます。それまでは実行中として扱います。

## 検証

ブラウザfixtureが失敗した場合は、試験結果のディレクトリに `backend.jsonl` を保存し、`backend-log` として添付します。fixture用backendは `debug` で記録するため、一時DBの削除後も失敗直前の経過を調べられます。`bun run logs -- --file <backend.jsonlのパス> --level warn` で閲覧できます。

Toolchainのlive検証も、一時DBを削除する前に運用ログを `verification-reports/toolchain/live-backend.jsonl`（0600。ローカルの検証記録でリポジトリには含めない）へ保存します。通常の安全なlogger出力だけを保存し、Providerの生応答は記録しません。

`EUMENES_LIVE_VOICE=1 bun scripts/voice-live.ts` は、一時DBの隔離backendで実TTSの試験入力→実ASR→検索・本文取得→実LLM回答→実TTSを確認します。最終回答と読上げ文の一致・音声の取得も合格条件です。運用ログは `verification-reports/voice-live/backend.jsonl`、試験の入力・回答・出典は `result.json`（双方0600。ローカルの検証記録でリポジトリには含めない）へ別々に保存します。試験結果は会話本文を除外した運用ログとは区別し、実マイク・スピーカーの受入試験とも区別します。

`api/infrastructure/logger.test.ts` はJSON形式、並行処理のID分離、秘密の除外、世代管理、書込み失敗時の継続、HTTPの相関ID、閲覧時の絞込みを確認します。`api/application/logging.test.ts` は一時DBとLARM未設定のbackendを実際に起動し、入力受付→ジョブ→推論失敗→終了のログを確認します。これらはfixture試験であり、liveのProvider疎通や実マイク・再生の受入ではありません。

## Claude Agent SDKの認証・経路

送信前検証でSDKが報告した資格情報の種類が接続の認証方式と一致しない場合、`inference.cloud_agent_auth_mismatch` に `connectionId`・`auth` と、SDKが返した列挙値 `apiProvider`・`apiKeySource`・`tokenSource` を記録し、メッセージを送らずに失敗します。資格情報そのものは記録しません。専用リソースが使えず会話経路へ戻すと課金経路が変わる場合は、`inference.route_billing_mismatch` に `taskId`・専用リソースの `connectionId` と `billingPath`、戻せなかった会話経路の課金経路（`source`）を記録してLARMだけで実行します。attemptには `session_role`・`task_id`・`billing_path`・`agent_session_id` とキャッシュ使用量・費用を保存し、実行記録APIから辿れます。忘却で失効した試行は `revoked` になり採用されません。

保存済みの思考レベル（`general.reasoningEffort`）を、呼出しのモデルが受け付けないと分かる試行は、プロバイダーを呼ぶ前に失敗させ、`inference.reasoning_effort_unsupported`（`warn`）を記録します。続けて同じ試行の `inference.attempt_failed` に `reason: "reasoning_effort_unsupported"` が出ます（Claude Agent SDK が知らない名前のときは `cloud_agent_reasoning_effort_unsupported`）。出す項目は `inferenceId`・`source`（`larm` か `cloud`）・`connectionId`（クラウドのとき）・`kind`（保存済みの値）・`count`（そのモデルが受け付ける値の数）です。受け付ける値の一覧と会話本文は出しません。出るのは次のときです。
- LARM の試行で、値が `low`・`medium`・`high` のどれでもない。たとえば会話にクラウドのモデルの `xhigh` を選んだまま、LARMだけで動く背景の呼出し（OCRの補正など、経路を指定しない制御）が走った。
- クラウドの試行で、接続の catalog（Codex の `model/list`、Claude の `supportedEffortLevels`）にそのモデルの一覧があり、値がその中にない。たとえば Agency の専用リソース（`agency.thinkResourceId`）のモデルが、会話のモデルより狭い一覧を持つ。
値を別のものに変えて送ることはなく、LARMとクラウドの間の代替もしません。catalog が読めない、または catalog にそのモデルが無いときは判断できないので、このログは出ず値をそのまま送ります。確認は `bun run logs -- --event inference.reasoning_effort_unsupported`、直すのは画面の思考レベルの選択です（[思考レベル](settings.md#思考レベルgeneralreasoningeffort)）。

## Codex SDKによる調査の失敗


利用可能な場合だけ `exitCode`、許可した `processSignal`、HTTPの `status`、許可したProviderコードの `validationCode` を追加します。SDKイベントと例外の生メッセージはメモリー内で分類し、通常ログ・会話・DBへ保存しません。`inferenceId/attemptId/jobId/subjectId` からagentの `runId/taskId` を辿ります。`queue.settled.reason` とtask APIのerrorCodeにも分類を保持し、会話のcompletedを調査成功とは扱いません。


## Codexの常駐プロセスとスレッド

接続種別 `codex-sdk` は、組（API キーの有無と値・接続先・Web検索の有無）ごとに `codex app-server` を1つ常駐させ、その上の固定スレッドに会話を載せます（[設計](../spec/.archived/codex-input-cache-structure-2026-11-12.md)）。Codex のホームは SQLite と同じ場所の `codex-home/` で、backend の起動時に空にして作り直します。個人の `~/.codex` は読みません（CLI ログインの `auth.json` だけをリンクで共有します）。スレッドが1本もなくなったプロセスは止め、最後のプロセスが終わるとホームを空にします。

| イベント | 項目 | 内容 |
| --- | --- | --- |
| `inference.codex_thread`（debug） | `mode`・`sdkThreadSlot`・`sdkThreadIdleMs` | `new`（スレッドを作る）・`append`（続きだけを送る）・`reset`（先頭に戻して全部を送る）。呼出しごとに1行。番号は同一起動内だけの連番で、前回解放から再取得までのミリ秒は再利用時だけ記録する |
| | `count` | その時点で生きているスレッド数（使用中を含む。上限は全体で32、同じ先頭の空きは2） |
| | `attemptId`・`connectionId` | 呼出しの試行と保存済み接続の ID |
| | `outcome=prepared` | 先に巻戻しを始めた本文用スレッドを取得した。接続準備の完了や入力キャッシュの読取を表す値ではない |
| `inference.codex_reply_preparation` | `attemptId`・`sdkThreadSlot` | 直接返答または着手判定と組になった返答が完了したとき、次の本文用にスレッドの巻戻しを開始。着手判定の入力開始時に直前の本文用スレッドを準備した場合は判定側の試行を記録する。準備を開始しても、次の入力の照合や取消で未使用になることがある |
| `inference.codex_process` | `outcome` | `started`（ハンドシェイクまで終わった）・`exited` |
| | `count` | その時点で生きているプロセス数 |
| | `exitCode`・`processSignal` | `exited` のとき、分かる場合だけ |
| `performance.stage` | `phase=codex_process_ready` | 呼出しでプロセスを確保するまで。初回はホーム準備と初期化を含む |
| `performance.stage` | `phase=codex_thread_ready` | スレッドの選択と準備。作成、巻き戻し、続きのいずれかを `mode` で確認できる |
| `performance.stage` | `phase=codex_turn_start` | `turn/start` の送信後、開始応答または先に届いた完了を待つ時間 |
| `performance.stage` | `phase=codex_turn_completion` | 開始待ちの後、ターンの結果を受け取るまでの時間 |
| `inference.codex_usage_updated`（debug） | `promptTokens`・`cachedTokens`・`completionTokens` | そのSDKターンの累計。報告された入力または出力の累計が増えたときだけ記録 |
| | `providerPromptTokens`・`providerCachedTokens`・`providerOutputTokens` | Codexが直近のモデル応答について報告した計数 |
| | `modelContextWindow` | Codexが報告した実効コンテキスト長 |
| `inference.codex_output_unfinished`（warn） | `kind` | 書きかけで打ち切られた（時間切れ・取消）出力の種類。`tool:<関数名>`（ツール呼出しの名前まで書いた）・`reply`（返答文を書いていた）・`tool`（どちらとも決まる前の JSON）・`text`（JSON でない） |
| | `count` | 打ち切りまでに書いた文字数。本文は出さない |

会話本文・指示文・出力 schema・認証情報・Codex の生応答は出しません。このイベント群（`inference.codex_thread` など、この節の行）は、見分けに使うハッシュも出しません。入力の区画ごとの短いハッシュを出すのは、次の節の `inference.input_sections` だけです。

読み方:

- `append` は同じ推論要求で、保持済みの入力と直前に返した応答・ツール呼出しが今回の先頭に一致するときに使います。別の発話で推論要求が変われば、同じ会話でも `reset` で先頭のキャッシュを使える場合があります。`new` が続く場合は、先頭（モデル・system・ツール一覧・出力 schema・思考量）と利用できるスレッドの有無を確認します。`append` の `usage` はその呼出しの消費量（スレッドの累計の差）です。
- Codex の通常の推論では、主会話・専門担当・背景処理ともに `thread/start` で `tools.experimental_request_user_input.enabled=false` を指定し、Codex 組み込みの質問ツールを入力から外します。Eumenes の指示・ツール一覧・出力形式は維持します。主会話のスレッドは、同じ接続で指示が一致しても他の処理と分けます。
- 組み込み Web 検索を明示した呼び出し（`nativeWebSearch: true`）は検索専用の設定を使います。別経路で SDK を直接使う `web.note` と `inspect.source` も、それぞれ検索とソース調査に必要なツールを維持します。
- 主会話の返答で、選ばれたスレッドがその会話の前回のスレッドと異なる場合は、前のセッションまでの原文を圧縮要約に置き換えてから送ります。履歴の境界を進めた回は `dialogue.input_cut` の `reason=codex_thread_changed` と、デバッグパネルの送信入力から確認できます。`inference.input_sections` は主会話の返答でこの処理を済ませた入力を計測します。
- 同じ `attemptId` に複数の `inference.codex_usage_updated` があれば、SDKターン内で利用量が複数回増えています。消費量は最後の累計を使い、キャッシュで引き継いだ入力を比較するときは各モデル応答の確定値を使います。Codexが報告しなかった値は省略します。
- `exited` の直後の呼出しは、新しいプロセスで `new` から始まります（スレッドは作り直し）。`count: 0` の `exited` は最後のプロセスの終了で、そのときホームは空にされます。10分使われなかった後の `exited`（スレッドがなくなったための停止）は正常です。
- スレッドの捨て（10分の空き、作ってから30分、先頭ごとに空き2本、全体32本、取消で2秒以内に止まらない、ターンの失敗、忘却）は `thread/delete` で行い、ログは出しません。削除できなかったスレッドの記録ファイルはアダプタが消します。
- 忘却では、空いているスレッドをすぐ捨て、実行中のターンは終わりを待ってから捨てます。その後すべてのプロセスを止めてホームを空にします。その間に来た呼出しは、空になるまで待ってから新しいプロセスで始まります。
- 起動したプロセスが15秒以内に初期化へ応答しないときは止め、その呼出しは `cloud_agent_codex_unavailable` で失敗します。
- ツールの選択で `arguments` が JSON の object でなかったとき（モデルが検索文などをそのまま書いた場合）は、`inference.codex_tool_arguments_invalid`（`warn`、`kind`＝ツール名）を記録し、書かれたままの文字列でツールの実行側へ渡します。実行側が `invalid_tool_call` などの理由で断り、モデルが同じ返事の中で呼び直します（スレッドは続きます）。引数の中身は記録しません。選んだツール名が一覧にない、`arguments` が文字列でないときは、これまでどおり `cloud_agent_invalid_tool_call` でそのターンが失敗します。
- プロセスを起動するたびに、同じホームとログインで `codex debug models` を呼んでモデルの一覧を取り、どのモデルでも Codex 組込みのツール（`exec`・`wait`・`apply_patch`・協調エージェント）と `<multi_agent_role>`・`<multi_agent_mode>` の文が入らない形に直して、`model_catalog_json` として渡します（モデル名はコードに書きません。一覧のほかの項目はそのまま）。Web検索のプロセスは Codex の一覧のままです。一覧を作れなかったとき（CLI の失敗、10秒の超過、形の不一致）は `inference.codex_catalog_unavailable`（`warn`、`reason`＝`catalog_unavailable`・`catalog_timeout`・`catalog_too_large`・`catalog_invalid`・`catalog_write_failed`・`catalog_failed`）を記録し、そのプロセスは Codex の一覧のまま起動します（入力が 約 3,500 token 多くなります）。
- 出力の上限（1フレーム1 MiB、1ターン4 MiB）はターンごとです。超えると `cloud_agent_output_limit` でそのターンが失敗し、スレッドは捨てられます。

スレッドを捨てた後も、Codex 自身の SQLite（`logs_*`・`thread_history_*` の WAL）に本文が残ることがあります。これらはホームごと、最後のプロセスの終了時（10分の空きの後、または忘却の後）と backend の起動時に消えます。

入力の中身は `bun scripts/codex-wire-capture.ts` で確認できます。実 Codex CLI を一時ホームで起動し、通信なしの受け口へ向けて、最初の呼出し・`append`・`reset` の `input` の並びと `prompt_cache_key` を表示します。モデルは呼びません。

CLI 0.179.0 との[互換性検査](../spec/verification/llm-intake-wait-2026-12-18/README.md#互換性の検査)では、プロセス起動時と `thread/start` の両方で `incremental_tools`、`untrusted_as_tool_output`、`reasoning_effort_override` を無効にしました。ホストの指示は1回だけ送り、履歴は権限のない資料として渡します。推論強度の指定は引き続き `turn/start` の `effort` に渡します。CLI を更新したときは、上記の送信検査で指示・履歴・強度と巻戻し後の鍵を確認してください。

先行準備は `bun --no-env-file scripts/codex-prewarm-capture.ts` で検査できます。実 CLI からループバックの WebSocket へ送る合成会話で、準備要求の入力が空であること、実生成の先頭に指定した developer 指示が1件だけあり、推論強度・出力形式・段階ごとの鍵が保たれることを確認します。外部のモデルは呼びません。

[先行準備の実接続比較](../spec/verification/llm-prewarm-2026-12-18/README.md)では、出力を伴わない準備の入力報告量と実生成の利用量を分離しています。準備に成功したこと、準備結果を参照できたこと、実生成で入力キャッシュを読めたことは個別に判定します。準備の報告量から請求額を算出しないでください。

## 入力の区画とキャッシュの切れ目（2026-11-22追加）

Codex の `inference.codex_input` は SDK 送信直前の指示、出力形式、機能、記憶、ログ各件、状態と今回の入力の推定量・起動内限定の鍵付きハッシュを残します。`count` は画像数、`mode` はスレッドの使用方法です。初出力と本文公開を区別する計測項目は[正常系の出力量](#正常系の出力量)を参照してください。`wirePrefix` は送信区画の一致、実際のキャッシュ読取は `inference.codex_usage_updated` で区別します。音声実行に付随する詳細は `debug` で記録します。

LLM呼出しの試行ごとに、`inference.attempt_started` の直後に `inference.input_sections` を1行記録します（`debug`）。同じ種別の連続する呼出しで、入力の先頭から何トークン目までが前回と同じだったか、最初に分かれた区画はどれかを、あとから集計するための記録です（[集計](performance.md#保存済みログから会話の基準値を取る)）。

| 項目 | 内容 |
| --- | --- |
| `attemptId`・`inferenceId`・`subjectId`・`purpose`・`source` | `inference.attempt_started` と同じ。`runId` などはログの文脈から付く |
| `conversationId` | 呼出しに `agentSession.conversationId` があるときだけ。不透明なIDで、題名や本文は出さない |
| `count` | 区画の数（省略された分も含む実数） |
| `sections` | 区画を送信順に `role:label:tokens:hash` とし、`\|` でつないだ1つの文字列 |

区画は次の順です。ツール定義があれば1区画（`tools:tools:…`）、出力スキーマがあれば1区画（`schema:schema:…`）、その後に各メッセージ。実際の送信順（Codex は instructions とツール、他経路はツール配列が先頭側）に合わせています。

- `role` は `system`・`user`・`assistant`・`tool`、またはツール定義・スキーマを示す `tools`・`schema`。
- `label` は固定の語だけです。本文の先頭行が、製品が入力に書く見出し（`## Memory`・`## Summary`・`## Earlier`・`## Rules`・`## Agency`・`## State`・`## User`・`## Host notice`・`## Candidates`・`## Pending`・`## Retry`・`## Points`・`## Task`）と完全に一致するときだけ、その見出し名（`## ` を除く）。`<あなたの今の状態` で始まるものは `agency-state`。それ以外は、利用者や道具が `## ` で始まる文を書いた場合も含めて `system`・`text`・`tool-calls`・`tool-result` の固定語で、本文の一部は出ません。
- `tokens` は推定トークン数（`estimateTextTokens` / `estimateJsonTokens` / メッセージ枠の見積り）で、課金や利用量の値ではありません。
- `hash` は区画の本文（メッセージは本文・ツール呼出し・画像枚数、ツール定義・スキーマは JSON 化したもの）の HMAC-SHA256 の先頭12桁です。鍵は起動のたびに乱数で作り、メモリだけに置いて保存も出力もしません。短い発話でも、鍵がないと候補を試して本文を割り出せません。同じ値かどうかの比較にだけ使い、**同じ起動の中でしか比べられません**（再起動をまたぐと一致しません）。同じ行の `bootId` が起動の区別です。
- `sections` は4096文字までです（他の文字列項目は256文字まで）。超える場合は、区画を途中で切らず先頭から入るだけ入れ、最後に省略した区画数を `|…+N` で示します。

同じ試行で、入力の最後のメッセージ（呼出しごとに変わる部分）の内訳を `inference.input_tail` に1行記録します（最後が利用者のメッセージで、製品の見出しを含むときだけ）。`sections` の形は同じで、`role` は `part`、`label` は次の固定語です。本文は出ません。

| `label` | 内容 |
| --- | --- |
| `Memory`・`Summary`・`Earlier`・`User`・`Host notice` ほか | その見出しの区画 |
| `State.now`・`State.work`・`State.presented`・`State.shared`・`State.plans`・`State.goals`・`State.media`・`State.interests`・`State.other` | `## State` の項目（今・仕事・提示中・共有中・予定・目標・受領した生成画像・関心と問い・そのほか） |
| `Agency.<キー>` | `## Agency` の状態（JSON）の最上位のキーごと（`notes`・`researchLog`・`assignments` など、パッケージが書くキー名。英数字でないキーは `Agency.other`） |
| `Rules` | その回にだけ載る規則の区画（`## Rules`） |
| `Data.<キー>` | 背景呼び出し（`subjectId` が `background:` で始まる）で、最後のメッセージが JSON の object 1つのとき、その最上位のキーごと。利用者の発言が JSON でも、背景呼び出し以外では出さない |

本人が30分以上空けて戻ったとき（[agency.md](agency.md#本人が戻ったときのまとめ)）は `agency.returned`（`info`、`subjectId`＝会話、`gapMs`＝前の気配からの間隔、`count`＝まとめた件数）を1行出します。本文は出しません。

返事が使ったツールは、返事ごとに `agency.reply_tool_called`（`info`、`runId`、`kind`＝ツール名）で1行ずつ記録します。引数と結果は出しません。どのツールがどれだけ使われているかを数えるための記録です（[計画](../spec/.archived/conversation-input-size-budget-design-2026-11-28.md)）。

## LLM生成JSONの補正と拒否

`llm_json.rejected` は共通JSON処理が補正を採用できなかった理由をdebugで記録します。`reason` は `llm_json_duplicate_key`（重複キー）、`llm_json_unsafe_repair`（値・構造の変更が必要）、`llm_json_incomplete`（途中切断）、`llm_json_too_deep`（深さ超過）、`llm_json_too_large`（容量超過）、`llm_json_invalid_syntax` 等の固定コードです。容量と、その処理のrunId/jobId等の実行コンテキストを記録し、キー名・値・生応答は含めません。補正成功はdebugの `llm_json.corrected` で区別します。これは保存前の構文観測であり、取消・古い結果・rollbackを確定した処理失敗として扱いません。処理の拒否は各domainの採用判定後の既存warnログが正本です。

workerは共通補正の拒否分類を `agent.control_rejected.validationCode` と修正通知に保持し、元のJSON.parseの別の構文エラーで上書きしません。途中切断・通常の構文不正は従来の安全な詳細分類も使用します。会話function引数でも同じ固定コードと `validationPath=arguments` を修正資料に渡します。補正で正常なJSONになった後の型・ツール権限・根拠の違反は、各domainの既存検証と分類が正本です。

## 応答開始までの時間を調べる（2026-10-14追加）

`performance.stage` は `performance.now()` による区間時間です。成功した区間は `debug`、失敗した区間（`outcome=error`）は `info` で記録します。既存の `runId` / `utteranceId` に加え、推論のProvider呼出しと回答後の態度判定では `inferenceId` / `attemptId` を下位のLARMログにも引き継ぎます。本文、音声、URL、設定やProvider応答は追加しません。`outcome=ok` はその処理から返ったという意味で、採用済みを意味しません。`error` には取消も含み、理由は既存の推論終了ログを参照します。

| component / phase・event | 区間と用途 |
| --- | --- |
| `dialogue / generation_prepare` | キューのclaim処理内で、採用履歴・展開する指示・今回入力を組み立てる時間。writerの待ち時間は含まない |
| `dialogue / generation_input_refresh` | 生成開始後に添付を解決し、応答に添える作業結果を更新する時間 |
| `dialogue / generation_respond` | 会話エージェントが応答・ツール呼出しを終えるまで |
| `dialogue / tool_execution` | 検証済みのツール呼出し1回の時間。`kind` に登録済みのツール名を記録する |
| `dialogue / query_embedding` | `find_toolchain` の検索用embedding待ち。`tool_execution` の内側で計測する |
| `dialogue / generation_settle` | writerに入ってから会話応答の採用・失効を処理する時間 |
| `larm / main_connection_wait` | 同じ主会話接続の先行要求待ち |
| `larm / provider_ready` | 接続・claim・必要なrenew等が返るまで。`kind` がProviderの役割。再利用ならほぼ0 |
| `inference / context_fit`、`larm / context_fit` | 実際に送るメッセージをウィンドウに合わせる処理。正式計数を使うLARM経路では、下の `token_count` で確認する |
| `larm / request_prepare` | LARMに渡す要求の構築・検証・シリアル化 |
| `larm / token_count` | 正式token計数とその契約検査。計数不要のProviderでは即時に返る |
| `larm / response_headers` | HTTP要求開始からヘッダー到着まで。body受信完了・純粋なモデル計算時間ではない。`kind` は操作名 |
| `inference / provider` | ASR/LLM/TTSのadapter呼出し全体。接続・計数・受信も含む |
| `inference / provider_first_delta` | adapter呼出しから、空白以外の本文差分が初めて推論層に届くまで。公開保留中でも記録し、差分なしの呼出しでは値がない |
| `inference / answer_delivery` | 回答生成後の態度判定の実際の待ち時間。接続準備・収集処理を含みうる |
| `voice-dialogue / asr` | 音声認識要求から結果が返るまで |
| `voice-dialogue / input_control` | ASR後の言語・継続関係・入力完了判定。ASR自体と区別する |
| `inference.prepared` | 推論試行開始からProvider呼出し直前まで。TTSでは発話態度の準備等を含む |
| `dialogue.body_policy` | 今回の生成が `held`（採用待ち）か `streamed` か。内容や保持理由の詳細は出さない |
| `dialogue.first_delta` | 生成処理開始から最初の非空本文を受け取るまで。`streamed` は生成中の本文通知、旧記録の `held` は公開前の保持を示す。生成処理ごとの最初の一回で、合成・再生完了や回答採用の時刻ではない |
| `voice.first_chunk_ready` | 合成処理作成から、最初の音声チャンクを採用・公開するまで。最初の試行が失敗しても最初に成功したチャンクで一回 |

廃止前の独立 Router の記録では、`inference.router_usage` に直接API呼出しの時間・結果・入力／キャッシュ読取／出力のトークン数が残ります。呼出し元の `runId` があれば `dialogue.router_selection` と照合できます。[担当選択の移行記録](../spec/.archived/conversation-first-toolchain-2026-11-21.md)

`larm.llm_timing.ttftMs` は従来どおり、接続確保後の計数等を含む最初の非空本文までの時間です。追加した `providerTtftMs` は計数完了後、生成要求の送信直前から最初の非空本文まで。通信、Provider内部待ち、応答ヘッダー後のexchange記録待ちを含むため、純粋なprefill時間ではありません。非streamのcontrol要求には本文TTFTを付けません。`totalMs` も単調増加時計に変更しています。

これらの区間は**入れ子**です。`generation_respond` にモデル呼出しとツール実行が含まれ、`provider` は `provider_ready`・`token_count`・`response_headers` などを含みます。全行の `durationMs` を合計すると内側の時間を重複して数えます。`inference.delivery_selected.durationMs` は採用するdelivery内の値で、既存deliveryをTTSで再利用した場合は過去の判定時間です。

特定の会話実行は `bun run logs -- --id <run-id> --event performance.stage --json` で区間だけを確認できます（成功した区間は `debug` で起動した期間のログにだけあります）。複数の実行の分布は[性能の集計手順](performance.md#保存済みログから会話の基準値を取る)を参照してください。

### 音声入力：話し終えてから入力欄に表示されるまで

ブラウザは、文字起こしを入力欄に表示した時点で送る確定要求（`POST /api/voice/turns/:id/commit`）に、その発話の区間の時間（ms・数値だけ）を添えます。サーバーはそれを debug の `voice.input_timing`（`utteranceId` 付き）に記録します。本文・音声は含みません。

| 項目 | 意味 |
| --- | --- |
| `endToSegmentMs` | 最後に声と判定した時点から、区間を切って渡すまで（無音の待ちと検出の遅れ） |
| `encodeMs` | WAV への変換 |
| `uploadMs` | 区間を渡してから送信が受け付けられるまで（前の送信の待ちを含む） |
| `uploadToShownMs` | 受付から入力欄に表示されるまで（ASR・変更通知・ブラウザの再取得） |
| `audioMs` / `preRollMs` / `trailMs` | ASR に送った音声の長さ、そのうち確定前に残した分、最後の声の後の無音 |

回答の音声は、区切りの再生が終わったときの再生報告（`POST /api/voice/turns/:id/played`）に、その区切りが前の区切りの終了から何ms後に鳴り始めたか（`gapMs`）と、音声の取得が前の区切りの終了より何ms遅れたか（`fetchLateMs`、間に合えば0）を添えます。サーバーは debug の `voice.chunk_gap`（`utteranceId`・`chunkIndex`）に記録します。最初の区切りには付きません。

サーバー側の内訳は同じ `utteranceId`（ASR の `subjectId`）で、`performance.stage`（`purpose=asr`）の `provider_ready`（LARM 接続の待ち）と `response_headers`（認識）、`inference.attempt_*` の `source`・失敗理由、`voice.input_prepared` で見ます。`bun scripts/voice-latency.ts [--since TIME] [--limit 20]` が発話ごとに突き合わせて一覧にし（回答ごとの区切りの間の無音の中央値・最大も出す）、`uploadToShownMs` から ASR の所要（受付〜`voice.input_prepared`）を引いた残りを「通知と再取得」として出します。表示されなかった発話（空の文字起こし・取消）は記録されません。

ブラウザではUser Timingに次のイベントを残します。外部送信はせず、各名前につき最大64件、上限到達時にその名前の古い記録をクリアします。`detail` はrunIdまたはutteranceIdとchunkIndexだけです。

- `eumenes.text_received`：SSEで最初の表示可能な本文を受け取った時点。
- `eumenes.text_committed`：その本文のReact commit後のeffectまで。ピクセルの描画時刻とは区別する。
- `eumenes.audio_fetch`：live音声チャンク取得時間。
- `eumenes.audio_decode`：音声decode時間。
- `eumenes.playback_scheduled`：AudioBufferSourceのstart呼出し時点。Bluetooth・機器バッファ・WAV先頭の無音を含む可聴音の時刻ではない。

ブラウザConsoleで `performance.getEntriesByType('measure').filter(x => x.name.startsWith('eumenes.'))` を確認できます。サーバーとブラウザの単調時計の値を直接引き算せず、IDで対応させ、それぞれの区間を比較します。実際の初回描画・発話終了・最初の可聴音は実機器受入で別に確認します。

再計測は `bun scripts/response-latency-live.ts --run`（adapter経路、各3回）と `bun scripts/response-latency-api-live.ts --run`（一時DBの会話API、文字3回・合成音声入力3回）です。保存済み接続はsettings domainの読み取り専用操作で取得し、API試験では一時backendの設定APIに保存します。後者はtools無効・新規会話であり、通常の個人履歴付き会話の代表値ではありません。音声API試験は最初のチャンク取得後に停止します。両方とも本文と音声ファイルをレポートに保存せず、機器の録音・再生やOpenAI/Claude比較は行いません。結果は `verification-reports/response-latency{-api}-live/`（ローカルの検証記録。リポジトリには含めない）。同じ入力・prompt・出力制約ではない二経路の値を引き算してアプリの追加遅延としないでください。

LARMが`timings`を返す場合、`larm.llm_timing`に`providerPromptMs`（入力処理）、`providerDecodeMs`（生成）、`providerPromptTokens`（処理した入力）、`providerCachedTokens`（再利用した入力）、`providerOutputTokens`（生成token数）を追加します。これはProvider報告値です。5項目の有限・非負の数値だけを抽出し、未知項目・文字列・生応答を記録しません。未提供は不明として省略し、0で埋めません。`promptTokens`はusageの入力全体、`providerPromptTokens`はtimingsの処理済み入力であり、同じ値とは限りません。クライアントの`totalMs`との差には計数・通信・Provider内部の待機などが含まれ得るため、その差をqueue時間と断定しません。

### LLM streamの終了診断

`larm.llm_timing`は読取りに失敗した場合も、届いていた許可済みのusage・Provider timingsを記録します。`finishReason`は`stop`・`tool_calls`・`function_call`・`length`・`content_filter`・`unknown`だけです。`streamDone`はstream終端の受信（JSON応答では本文の解析完了）を1/0で示します。終了理由自体が届かない場合は省略します。`maxTokens` は送った出力の上限（呼出しが頼んだ値と、接続先が claim で返した出力予約 `outputReserveTokens` の小さい方）です。予約で削られたときだけ、呼出しが頼んだ値を `requestedMaxTokens` に残します。`finishReason=length` で `requestedMaxTokens` があれば、切れたのは呼出しの上限ではなく接続先の出力予約です。

`streamFailure`は`output_limit`・`content_filter`・`missing_end`・`empty_output`・`invalid_tool_calls`・`aborted`・`invalid_response`・`read_error`を区別します。外向きのエラーは`chat_stream_incomplete`で、途中の本文・引数を採用しない判定は維持します。ただし、正常に終わって本文もツール呼出しも無い`empty_output`だけは外向きを`chat_output_empty`に分けます（会話の呼出しでは、その呼出しだけが終わり、推論の依頼は残ります。返事なしとして完了して`dialogue.no_answer`を記録します。ただし local ハーネスで利用者の発言に何も返さなかった回は、下の`dialogue.turn_failed`になります。ほかの呼出しでは失敗です）。思考（reasoning）の文字数は`reasoningChars`に数だけを記録します。例えば`output_limit`は出力上限到達を観測したもので、LARMの中継切断を示しません。usageやtimingsが届かない場合は不明として省略し、0にはしません。これらの診断には本文・引数・Providerの自由文は含めません。

会話の回は会話主導の担当選択で進めます（独立 Router パッケージ `eumenes_router` は退役済み）。`dialogue.choice_made`は欄を埋める呼出しごとに1件で、`kind`が `fill`、`decision`が結果（`fill`・`ask`・`none`・`unreadable`）です。欄を埋める呼出しが呼出しそのものの失敗で終わると、`dialogue.choice_failed`（`reason`＝その code）を warn で残し、会話の回が答えます。クラウドの会話モデルには、欄の schema を厳密な structured output の形（1つの object、全部の欄が必須で、使わない欄は null）で送ります。利用者の言葉・依頼文は記録しません。`dialogue.turn_failed`は、回の中の呼出しがまだ何も話さないうちに失敗した（利用者の発言に会話の呼出しが何も返さなかったときを含む）回ごとに1件で、`kind`が回の種類、`reason`が失敗の符号です。このときホストは決まった一言を回の答えにします。モデルの答えのない回（ホストの言葉だけ、または何も話さない回）は、推論の依頼をホストの答えとして受け入れます。受け入れられなかった（設定の変更・期限切れ）ときは`dialogue.answer_request_not_accepted`（`reason`）を記録し、回は完了します。回が採用されずに終わった後でも、音声で再生できた文はエージェントの発言として会話の記録とチャット欄に残ります。

補助接続の内部処理では物理的にmainへ置き換わっても、`sessionRole`へ呼出し元の`auxiliary`または`subagent`を保持します。`profile`だけで会話段を分類せず、`phase`・runId・attemptId等と対応させてください。接続を比較するrunnerは、同一接続の対照でも論理的な呼出し元を記録します。

検証runnerは`flushLogging()`で既に発行された記録を排出してからファイルを集計します。この操作は生成・接続の完了を待つものではなく、呼出しと接続終了の待機を済ませてから使用します。

usageが複数のフレームに分かれて届く場合も、診断ではそれまでに届いた有効な各計数を保持します。空のusageや不正値で既知の計数を消しません。上限到達・content filterを観測した理由も保持し、後続の終了フレームで別の拒否理由へ取り違えません。

### 対話用 Claude Code 端末イベント

対話用端末のイベント台帳 `terminal_events` へ新しい事実を記録したとき、`terminals.event_recorded`（`info`）を記録します。出力するのは `eventId`・`seq`・`sessionId`・`kind`（`started` / `steered` / `stopped` / `completed` / `waiting`）・`source`（`request` / `queued_steer` / `manual`）・`reason`・`attemptId`・`fileCount` だけです。手動プロンプト本文・`last_assistant_message`・変更ファイルパス中身・トークンは含めません。

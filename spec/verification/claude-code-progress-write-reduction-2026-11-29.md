# Claude Codeの表示用進捗の書き込み削減 検証結果

2026年11月29日 JST。基準コミットは `7b75df34`。変更版は同じコミットに今回の差分を重ねた固定コピーで検証した。 [実装計画](../.todo/sqlite-write-reduction-and-shutdown-plan-2026-11-29.md)

## 一時DBでの書き込み計測

利用者の発言で始めた実行中の作業を1件用意し、ランナーが返す証跡を固定した。`seq` と `lastTool` だけが変わる100件を模擬時計で500 ms間隔に与えた。観測区間は50秒で、既存の進捗判断が予約される60秒の境界より前に終了した。macOS 27.2.1 arm64、Bun 1.4.4、SQLite 3.54.0。ページサイズは4,096バイト、`journal_mode=WAL`、`synchronous=NORMAL`、`wal_autocheckpoint=1000`。

| 指標 | 基準版 | 変更版 |
| --- | ---: | ---: |
| 表示だけが変化した観測 | 100件 | 100件 |
| Writer投入 | 100件 | 0件 |
| 変更を伴うコミット通知 | 100件 | 0件 |
| 観測中のWALファイル増分 | 824,000バイト | 0バイト |
| Writer投入から処理開始までの待ち時間（p50 / p95 / 最大） | 0.0024 / 0.0070 / 0.0311 ms | 投入なし |

WALの値は一時DBでのファイル増分。 [固定観測の試験](../../api/domains/claude-code/test/progress.test.ts)

## 内蔵SSDでの変更前後の実測

同じMacの同じSSDに一時DBを置き、実際のClaude Code domainの保守処理を呼んだ。模擬ランナーは、利用者の発言から開始した通常作業48件について、証跡を固定したまま `seq` と `lastTool` を各80回更新した。1試行3,840件。観測の投入を50 ms間隔に揃え、模擬時刻では500 msずつ進めた。変更前と変更後を順序を入れ替えて5回ずつ実行し、同じ照会で更新を返さないアイドル試行を3回挟んだ。起動とDBの初期投入を計測前に済ませ、各区間は実時間6.5秒とした。区間にはサービスとDBの正常終了、終了後の待機を含めた。

作業ディレクトリがあるAPFSの物理ストアを `disk0` と照合した。SSD全体はmacOSの `IOBlockStorageDriver` の `Bytes (Write)`、検証プロセスは `proc_pid_rusage()` の `ri_diskio_byteswritten` の増分で比較した。単位は10進MB。各セルは中央値（最小–最大）。 [Appleのストレージドライバー](https://github.com/apple-oss-distributions/IOStorageFamily/blob/main/IOBlockStorageDriver.cpp#L143-L172) · [macOSのプロセスカウンター](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/sys/resource.h)

| 測定対象 | アイドル（3回） | 変更前（5回） | 変更後（5回） |
| --- | ---: | ---: | ---: |
| `disk0` に送られた書き込み | 3.79（2.97–316.55）MB | 48.35（41.86–520.24）MB | 8.15（3.78–899.10）MB |
| 検証プロセスの書き込み | 0.43（0.18–0.43）MB | 32.95（32.75–32.95）MB | 0.43（0.18–0.43）MB |
| Writer投入と変更コミット（各試行、各指標） | 0件 | 3,840件 | 0件 |

SSD全体では中央値が40.20 MB減り、5組の比較のうち4組で変更後の値が低かった。検証プロセスは中央値で32.52 MB減った。SSD全体の値には同時稼働中の他プロセスの書き込みが入る。今回取得したのはホスト側の書き込み量。SSD内部のNAND書き込みと、実ランナーを使った通常利用での削減率は未計測。

## 状態更新と復旧

- 作業状態と公開状態照会は、保存済みリビジョンのまま表示用の最新値を返した。重複・古い連番はWriterに入らず、新しい証跡や質問は保存された。旧版の作業行は証跡参照を補完した。128件を超える作業はWriterに入り、保守処理後に空きが再利用された。
- 60秒で進捗判断を1件予約した。予約と同じコミットで表示文・観測時刻・連番を保存し、予約後の観測を判断ジョブの準備時に引き渡した。予約回数と判断入力を基準版の同じfixtureと照合した。
- 取消を取り消したトランザクションと `SAVEPOINT` で表示が復帰した。取消のコミット後と権限失効後に届いた観測は採用されず、期限切れで表示が失効した。`claude-code.close()` では表示専用の追加コミットが0件だった。
- 一時DBだけを使う子プロセスを `SIGKILL` で終了した。再起動後に同じ実行IDの表示を取り直し、コミット済みの質問・結果・未配送通知を確認した。結果配送は1件。ランナーが実行を返せない作業は中断・停止未確認となった。重複起動と重複回答は0件だった。
- Claude Codeの進捗・質問・回答・画像・復旧、キューの復旧と終了処理の対象試験は31件合格。既存のClaude Code結合試験2ファイルで、現行のbundle登録に必要な画像用adapterをfixtureに追加し、既存の期待値で動作を確認した。 [進捗と質問の結合試験](../../api/application/work/claude-code-improvements.test.ts) · [復旧試験](../../api/application/work/claude-code-task-recovery.test.ts)

## 標準検証と反映

`application` を含む標準検証では、`buildServices` からメモリとキュレーションの初期化を切り出し、サイズ違反を解消した。登録目標の結合試験2件は現行バンドルに必要な画像用アダプターをfixtureに追加し、従来の期待値で通過した。固定コピーで `bun run verify -- --domain claude-code --domain dialogue --domain tool-runtime --domain queue --domain application` が合格した。Bun 1,052件、Web 18件。 [起動時の初期化](../../api/application/server-services.ts#L187) · [登録目標の試験](../../api/application/agency/goal-claude-execution.test.ts#L76)

2026年11月29日20:20 JST、旧開発ランチャーに `SIGTERM` を送り、旧APIの `server.shutdown_completed` が `ok` になってから固定コピーで起動した。稼働版は基準コミット `7b75df34` と今回の実装・試験11ファイル。APIとWebの起動元を確認し、Claude Codeの作業ディレクトリは元のワークスペースを引き継いだ。固定コピー側の `dev:apply` は開発環境への反映前に一時DBで確認した。 [開発環境への反映手順](../../docs/setup.md#起動中の開発環境に変更を反映する)

同じAPI・WebのURLで応答があり、同じSQLiteファイルを開いていることを確認した。切替前に取得したメイン会話の直近8件のIDは切替後も読み取れた。Chromiumで会話画面と入力欄を表示し、ブラウザー経由のAPI応答と、ページ・ソース読み込みエラーが0件であることを確認した。

既存のClaude Codeランナーが元の作業ディレクトリで `ready` を返した。反映後に、稼働版と同じソースでClaude Codeの進捗・質問・回答・復旧の固定試験を再実行し、12件が合格した。この時点の読み取り依頼2件は会話エージェントの回答で終わり、ランナー起動に至らなかった。 [進捗の固定試験](../../api/domains/claude-code/test/progress.test.ts) · [作業の結合試験](../../api/application/work/claude-code-task-integration.test.ts)

## 固定コピー作成後の最初の実ランナー確認

2026年11月29日21:20 JST、検証専用の会話からEumenesの `package.json` の `scripts.start` と対応ファイルの存在を読み取り専用で調査した。

- 前回の2件は `find_toolchain` と `delegate` が利用できる状態で、会話エージェントがどちらも呼ばず回答を選んだ。追試では `find_toolchain` が `claude-code.request@7` を1位に返した。対象パスと `delegate` がモデル入力に含まれていたが、エージェントは作業範囲の再確認を求め、取り次がなかった。 [会話から委任する経路](../../api/domains/dialogue/service/routed-turn.ts#L558)
- 短い依頼ではClaude Code専任担当に取り次いだ。最初の専任担当はランナーの起動を選ばず、証跡未取得のまま「一部完了」とした。起動と証跡の取得を依頼に明示した回では `find_toolchain`、`delegate`、ランナー起動まで進んだ。 [専任担当の起動処理](../../api/domains/claude-code/lifecycle.ts#L474)
- 見守りペインへの配信で `▶ 実行`、実行中の `Read package.json`、`━━ 完了` と終了を順に受信した。実行中に同じ会話から進捗を尋ねると、会話エージェントは実行中で直近操作が `Read` と回答した。分離した検証会話はAPIで確認した。 [進捗の表示文](../../api/domains/claude-code/progress.ts#L14)
- 実ランナーの結果で `bun api/application/server.ts` と対応ファイルの存在を確認した。依頼元の会話には完了の要約を伝える自動通知が1件届いた。後から具体的な値を尋ねると、会話エージェントが `read_note` で既存の作業報告を読み、同じ値と対応ファイルの存在を回答した。 [作業報告メモ](../../api/application/agency/always-on-memory.ts#L77)
- 完了通知の約7分後、自律発話が同じ完了を再度伝えた。通知の実行記録は1件で、2回目は `agency:` のメッセージIDを持つ自律発話として会話に入っていた。 [自律発話の保存経路](../../api/application/agency/always-on-flow.ts#L427)
- 実行中の質問を含む追加の読み取り依頼3件は、いずれも会話エージェントが回答を選び、委任前に止まった。実ランナーからの質問と、その質問への回答による再開は未確認。質問・回答は前節に記載した固定試験を通過している。

依頼の実行IDは `9a1c144e-f3d0-42f8-9c4b-73818e954ac1`、進捗照会は `bf7f4d56-7083-4a61-9f9a-3ec76f0f2e00`、完了通知は `a4909d10-330e-44fd-a336-e242fcc754dd`、作業報告の読み返しは `e8dec3ed-379b-4279-a447-5133af4ce7f9`。作業IDは `eb9834ce-f8ef-4a2a-b64e-181051275be8`、ランナーの実行IDは `7d2fe00f-7e2b-4f4d-8b80-b6752c880706`。

この回のAPIは元の作業ディレクトリから起動しており、ビルド記録は `8f2f0899` の作業差分ありだった。今回の実装に関わるClaude Codeの `progress.ts`、`driver.ts`、`index.ts`、`task.ts`、`lifecycle.ts`、`decision.ts`、`jobs.ts` は固定コピーとバイト単位で一致した。

## 委任と完了報告を修正した固定コピー

- 会話の指示に、利用者が指定した担当を検索して同じ回に引き渡すことと、着手後に聞くよう頼まれた事項を依頼文に含めることを明記した。専任担当には着手可能な作業を実際に起動し、実行後に具体的な結果を要約へ入れるよう指示した。 [会話の指示](../../api/domains/dialogue/contexts/agency/always-on-reply.context.toml) · [専任担当の判断](../../api/domains/claude-code/decision.ts)
- 実ランナーへの回答が転送されても、専任担当の次の判断に回答記録が届かなかった。回答を既存の保存処理で記録し、同じ選択を実行後の判断に渡した。修正前に空になっていた判断入力に、質問・回答・発言IDが揃うことを既存の結合試験で確認した。 [回答の保存](../../api/domains/claude-code/task.ts) · [回答を引き継ぐ試験](../../api/application/work/claude-code-improvements.test.ts)
- 会話が保有する管理型Claude Codeでは、既存の所有権判定で担当報告の経路を選ぶ。返却済みの結果を作業報告にする短い間は約束した発話を扱い、自律計画で作業状況を知らせる発話を新規に作る指示を除いた。修正前は同じ作業で担当報告に加えて通知が発生し、通知を止めた段階でも自律計画から別の発話が先行した。 [通知の経路](../../api/application/toolchain/task-execution-port.ts) · [報告の反映を待つ間の発話](../../api/application/agency/always-on-cycle.ts) · [重複の回帰試験](../../api/application/work/claude-code-assignment-report.test.ts)

2026年11月29日、基準コミット `7b75df34` に前回の実装と今回の修正・試験・生成物を合わせた23ファイルの固定コピーを作成した。対象外の差分がないことと、固定コピーのファイルが実行で変化しなかったことをSHA-256で照合した。API・Webの両プロセスが固定コピーから動作し、専用のSQLiteとポートを使った。標準の管理型 `claude-code.request@7` を検証データ上で有効にし、`bun run dev:apply` を通して反映した。

| 時刻（JST） | 通常のWeb会話での確認 |
| --- | --- |
| 22:04:46 | Claude Codeへ起動スクリプトの調査を依頼した。会話エージェントが担当を検索し、管理型Claude Codeに委任した。 |
| 22:05:09–22:05:40 | 実ランナーが起動し、見守りペイン向けの配信に `Read package.json` が出た。ランナーから届いた `start` と `dev` の質問、および選択待ちを示す進捗の返答をWeb画面で確認した。進捗の照会で回答は適用されなかった。 |
| 22:05:55 | 利用者の `scripts.start` の回答が同じランナーの同じ質問へ1回だけ適用された。実行IDを保ったまま再開し、正しく終了した。 |
| 22:06:26 | 元の会話に `bun api/application/server.ts` と起動先ファイルの存在を伝える完了報告が届いた。見守りペイン向けの完了と終了の配信も確認した。 |

依頼の実行IDは `61f7af96-e55e-4479-83dd-c3da3d969fd9`、作業IDは `ff4a9365-d78e-4c22-8825-c76743dcc686`、実ランナーの実行IDは `7697fa03-9ceb-4d13-864c-e27525f65235`。標準検証 `bun run verify -- --domain claude-code --domain dialogue --domain tool-runtime --domain queue --domain application` はBun 315件、Web 18件が合格した。

完了報告後8分4秒にわたり会話を監視し、完了報告は1件、追加の自律発話と作業側からの通知は0件だった。Webのページエラーは0件。進行中の担当が0件であることと固定コピーのSHA-256を再確認し、22:15 JSTに検証用サーバーを正常停止した。

## 利用者の再起動後の開発環境

2026年11月29日22:38 JST、旧APIは `server.shutdown_completed` の `ok` を記録し、再起動後のAPIは `ready` になった。Webと同一オリジンのAPI経路はHTTP 200、既存の検証会話の保存済み報告を照会できた。起動元は開発用チェックアウトの `c7a79828` に作業差分がある版。今回の挙動に関わる13ファイルと生成済みコンテキストの該当3項目を固定コピーと照合した。

- 通常の起動スクリプト調査を検証専用の会話から依頼し、管理型 `claude-code.request@7` に委任された。専任担当の判断が2回タイムアウトし、既存の自動再試行で実ランナーが起動した。見守りペイン向けの配信に `Grep` が出て、同じ会話に `start` と `dev` の質問が届いた。進捗照会で回答待ちを確認した。
- 最初の回答では会話の出力が空になり（`chat_output_empty`）、会話エージェントが言い直しを求めた。ランナーへの回答適用は0回。保留中の質問への回答だと明示して `start` を選び直すと、回答が1回だけ適用されて同じ実行IDで再開した。
- 22:49:07 JST、`bun api/application/server.ts` と起動先ファイルの存在を伝える完了報告が元の検証会話に届いた。

依頼の実行IDは `6105d1c9-cf4a-4ea5-af1f-e1220a083930`、作業IDは `a4ca24d9-e160-416f-81ba-81c78dc1e77b`、ランナーの実行IDは `04e8b62b-c13c-407c-a384-672b3e7f6740`。選択を伝えた実行IDは `af261b7f-ead1-4341-b3ed-460e8cbf2a93`。

完了報告から8分2秒の監視で、完了報告1件、追加の発話と作業側の通知0件、ランナー実行1件、回答適用1回だった。以前の検証会話に保存済みの報告も再確認し、再起動後の再配送は0件だった。監視終了後もAPIとWeb経由のAPIは `ready` で、検証中の担当は残っていなかった。

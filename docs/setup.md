# 起動の詳細

README のクイックスタートの補足です。トークン、LARM、TTS、VOICEVOX の設定と、起動後の動作を記載します。

## 手順

1. `bun install`
2. 環境変数: 必要に応じて `.env.example` を `.env` にコピーします。`LARM_API_TOKEN` が export 済みなら追加のトークン設定は不要です。backend・開発サーバー・CLI は同じ環境変数を引き継ぐシェルから起動してください。`EUMENES_API_TOKEN` は空欄のままにでき、空欄なら初回起動時に `data/keys/api.token`（0600。`EUMENES_KEY_DIR` 指定時はその配下）へ乱数で生成し、backend・画面のサーバー・CLI が共有します（LARM トークンからは導出しません）。明示的に指定する場合は24文字以上にします。同じ `.env` を backend と画面のサーバーが読み、画面のサーバーが API への中継時に認証を付けます。ブラウザには token を渡しません。LARMの接続先は設定アーティファクトの「AIと接続」で登録し、SQLiteに保存します。既存の保存済み接続先はそのまま使います。未登録の間、LARMは未設定扱いで接続を試みません。Profileの既定値はありません。設定画面で選んで保存するまで、LARMには接続しません。保存済みの選択は維持します。claim で返る Provider の host は LARM と同じ host に限定されます。別の host を許可する場合は `EUMENES_LARM_PROVIDER_HOSTS` にカンマ区切りで列挙します。LARM token は LAN 上を平文で流れるため、信頼できる LAN でのみ使用してください。同じLinuxホストから使う場合は、設定画面で接続先を `http://127.0.0.1:9810`、audienceを `same-host` にします。LARM 認証は SAAA と共通の `LARM_API_TOKEN` を優先し、未指定なら `LARM_CONTROL_TOKEN` を使います。LARM の声はチャット左上の「TTSモデル」で選びます。設定アーティファクトの「音声と入力」では発話スタイル・話す速さ・声の高さ・抑揚・音量を調整できます。声一覧と合成には claim した TTS Provider の baseUrl・model・token を使い、秘密をブラウザへ渡しません。声を選ばない場合は catalog の `default_voice` を使います。スタイル・高さ・抑揚は、選んだ声の catalog 項目が styles と範囲（`pitch_scale`・`intonation_scale`）を示しているときだけ、その項目に対して送信します。catalog が読めない声やこれらを示さない声には速さだけを送ります。設定がまだない場合の voice 初期値は `EUMENES_TTS_VOICE` で、それがなければ claim の voice または catalog の既定 voice を使います。秘密をリポジトリへコピーしないでください。
3. `bun run dev` を実行します。API の起動と画面のビルドを並行して進め、API の待受が確認できてから画面の配信と API の中継を始めます。Ctrl+C で両方を終了します。APIは実行中の処理とLARM接続の後始末を済ませてから終了し（最大30秒）、もう一度Ctrl+Cを押すとすぐに終了します。既にAPIを起動している場合は、一度終了してから実行してください。個別に起動する場合は、別々のターミナルで `bun run start` と `bun run dev:web` を使えます。
4. `http://127.0.0.1:5173` を開くと会話欄に入ります。「音声を開始」でマイクを許可し、日本語で話します。「停止」で録音と再生を終了します。再生中の次の発話は前の再生を割り込みます。

## 起動中の開発環境に変更を反映する

画面だけを変更したときは、同じチェックアウトの別の端末から `bun run dev:apply -- --web` を実行すると、API を稼働させたまま Web を反映できます。API・共有コード・依存パッケージの変更も反映するときは `bun run dev:apply` を実行します。画面のビルド失敗や時間切れでは前の画面を配信し続けます。成功したら確認するタブを読み直してください。ファイル保存による自動反映は無効です。

起動時は、画面のソース・共有コード・ビルド設定・インストール済みの依存などが一致すれば、前回検証した画面を再利用します。起動端末の `[web] AOT build reused` が再利用、`[web] AOT build finished` の `durationMs` が実際のビルド時間を表します。API と画面が応答すると `[dev] API and Web are ready.` が出ます。最初の画面を作れなかった場合は、ソースを修正して `dev:apply` で再試行できます。

開発用の Tailwind は `web/` を探索し、GLB・BIN・ONNX・WAV のバイナリをクラス名の探索から除きます。画面や部品のソースは引き続き探索され、バイナリも通常どおり配信されます。

API 子プロセスの起動から準備完了までは、起動端末の `[dev] API process ready` の `durationMs` で確認できます。開発用の API はモジュール読み込みと Git のリビジョン確認を並行して進めます。API の JSONL ログでは `server.startup_step` が設定・待受・サービス構築・復旧・サービス開始・ルートの組み立てと切替の内訳を記録し、開発起動では `load_modules` も記録します。`server.lifecycle_startup_step` では復旧・開始の各処理の時間を確認できます。開発用の API だけを起動して計測する場合は `bun scripts/dev-api.ts` を使えます。

反映は一件ずつ実行し、結果と失敗した段階をコマンドと起動端末に表示します。反映できるのは、この機能を含む版の `bun run dev` で起動した環境です。API の入れ替え中は、進行中の会話生成や音声ターンが中断されることがあります。SystemContext の生成が必要な変更は、`bun run context:build` のあとで反映してください。起動設定の変更は通常の起動手順で反映します。

## 待受と受入状況

backend は `127.0.0.1:8787` のみで待ち受けます。API・画面のサーバーともに単一ユーザーの端末での利用を前提にしています。画面のサーバーは同一オリジンからの要求にAPI認証を付けるため、同じ端末の別ユーザーもそのポート経由でAPIを使えます。複数ユーザーが同居する端末では開発サーバーを起動したままにしないでください。起動時に未適用のmigrationがある既存DBは、`PRAGMA integrity_check` の後にDBと同じディレクトリへ `*.pre-migration-<時刻>.bak.zst`（0600、圧縮済み）を作成してから適用します。最新3世代を保持し、整合性検査に失敗した場合は起動を中止します。Chrome/Chromium の Playwright fixture で画面・音声経路を確認しています。実マイク・ヘッドホンによる3往復の受入は未実施です。

## うまくいかないとき

- API に繋がらない: backend が `127.0.0.1:8787` で起動しているか、画面のサーバーと同じ `.env`・同じ API token を使っているかを確認する。既に起動中の API がある場合は、一度終了してから `bun run dev` を実行する。
- LARM が未設定・接続できない: 設定アーティファクトの「AIと接続」で接続を保存したかを確認する。保存するまで接続は試みられず、Profile の既定値はない。接続先は SQLite の保存設定が正本で、環境変数での再指定はしない。
- 音声が始まらない: ブラウザのマイク許可と、発話検出モデルの読み込みを確認する。読み込めない場合は音声入力を開始しない仕様。
- 障害の追跡は `bun run logs -- --level warn` から runId・jobId で絞る（[logging.md](logging.md)、[operations.md](operations.md)）。

## vendorの配布物

`vendor/` のパッケージ配布物は、最新の採用版を各パッケージ1個だけ保持します。採用版は `package.json`・`bun.lock`・manifest（またはprovenance）の参照を揃え、更新時に未使用になった旧版・候補の配布物と対応する `.sha256` を削除します。採用版のチェックサム、来歴、ライセンス、必要なパッチは一緒に保持します。

## DesignSystem

DesignSystem は `packages/design-system` の workspace package です。元の `main` から取り込み、Eumenes 内では `@eumenes/design-system` として管理します。画面のビルドがソースを直接読むので、部品だけのビルドはありません。元の MIT ライセンスを同梱しています。

関連: LARM の接続と予算は [larm.md](larm.md)、画面からの設定は [settings.md](settings.md)、通知と再接続は [realtime.md](realtime.md)。

実推論の検証もSQLiteに保存されたLARM接続設定を読み取ります。`EUMENES_DB` を指定した場合はそのDB、未指定なら `./data/eumenes.sqlite3` が対象です。backend側の読み取り専用操作で接続設定だけを取得し、製品DBのmigration・設定変更は行いません。認証情報はbackend内に留めます。

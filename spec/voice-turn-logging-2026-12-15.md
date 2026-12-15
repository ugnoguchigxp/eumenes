# 通常音声対話のログ集約（2026-12-15）

利用者合意済み。マイク入力から応答の再生終了までを1往復とし、通常の INFO は `voice.turn_summary` 1件とする。割り込み、取消、無音、読み上げなしでも終了理由を残す。発話再開で統合された入力は最後の発話へ引き継ぐ。WebSocket の区間、途中認識、句、再送を終了としない。

- voice-dialogue が発話 ID ごとに数値と相関 ID だけをメモリで計測する。入力・応答の状態遷移と再生報告の保存成功後に集計し、終端で一度だけ取り出す。新たな保存先や会話の判断条件は増やさない。
- 録音長はプリロールと無音を含む。ASR は録音終了の受付（WAV は受付）から入力採用までの残り時間、LLM は確定から応答処理の終了まで（待機とツールを含む）、TTS は句の合成時間の合計、再生は Web が開始と終了を観測し再生済みとして受理された句の時間の合計。処理は重なる。未計測の値は省く。
- 既存の再生報告に任意の再生時間、取消に任意の割り込み区分を付ける。どちらも診断専用。通常音声以外の独立した自動読み上げは再生セッションごとにまとめる。
- 成功した音声通信と内部工程を DEBUG へ移す。非同期の応答ジョブにも当該処理だけのログ設定を渡す。通常のテキスト会話や独立した他のジョブは従来どおり。警告、障害、クラウド切替は即時に残す。既存のタイムアウト等を用い、新しい閾値は設けない。
- 本文、音声、認証情報、設定、Provider の生応答をログへ渡さない。JSONL の形式、相関 ID と従来の詳細調査を維持する。

固定試験で正常、統合、再送、割り込み、取消、失敗、ログレベルの分離を確認し、消音 Chromium で通常音声を通す。実 LARM と実機器の結果は分ける。

## 検証結果

### 固定試験

- 30回に分けた入力と2句の再生、重複した確定と再生報告で、最終報告後の INFO は1件。再生を先に終えた場合は回答の採用時に1件。WAV の統合、割り込み、取消、空の認識、読み上げ無効、ASR 失敗、単独の自動読み上げ、別の非同期処理の出力レベル、機密情報の除外を確認した。
- `bun run verify -- --domain larm --domain inference --domain voice-dialogue --domain audio --domain live-voice --domain dialogue --domain delivery --domain tts-dictionary --domain settings --domain queue` は backend 2,168件と Web 245件成功。スキップ2件、対象外の警告7件。logger と実プロセスのログ試験も個別に成功。
- 上記に `--domain conversation` を加えると、既存のマイグレーション ID `dialogue/retire-parametric3d` の形式検査で失敗する。`bun run verify -- --domain application` は104件成功、同検査と `vendor/agency` の未参照アーカイブ検査の2件失敗。いずれも今回の変更前から存在する。
- `bun x playwright test tests/browser/voice-input.spec.ts tests/browser/voice-response-prefetch.spec.ts tests/browser/run-speech.spec.ts` は消音 Chromium で16件成功。専用 DB の API と模擬 LARM で、3入力の統合から2句の WebSocket 再生完了まで1件、次の手入力による取消1件。最終試行で PCM 送信成功72件と再生報告成功2件はすべて DEBUG。模擬側の補助サービス準備失敗は WARN に残った。応答の先読み、割り込み、旧世代の破棄も確認した。

### 実 LARM

保存済み接続と専用 DB を使い、合成音声1件を WebSocket で認識し、LLM と TTS へ渡した。音は出さず、受信した PCM の終端に消音扱いの再生報告を模擬した。1句、40,044バイトの PCM を受信し、計測中の INFO は `voice.turn_summary` 1件、警告・エラーは0件。録音4,101 ms、ASR 残り17 ms、LLM 5,275 ms、TTS 192 ms。再生時間は未測定。件数を確認するための単発試験であり、性能比較は[同一音声20組の比較](verification/streaming-asr-2026-12-15.md)を参照。

### 実機器

実マイク・ヘッドホンでの3往復は未受入。

# 日本語音声の先行再生の検証記録

2026-12-13（日本時間）。[設計](../../streaming-speech-2026-12-13.md) と [接続・設定・切り戻し](../../../docs/larm.md#日本語の音声対話と自動読み上げ)。対象は通常の音声手番と回答の自動読み上げ。実機での音声対話の受入は残っている。

## 実接続と消音ブラウザーを組み合わせた計測

保存済みの接続から声一覧を取得した後、同じ音声用 Connection で一覧順に各声を測定した。回答の生成だけは固定し、最初の読点付きの句を渡した時点を 0 ms とした。生成終了はブラウザーから再生開始の連絡が来るまで保留した。話し方の判定には実 LARM を使用した。外部サーバーは立てず、Hono のチャット読み上げ API が出力する SSE をメモリ内で消音 Chromium に中継した。計測対象はチャット側の要求・合成・配信・Web Audio。マイク入力、ASR、実際の回答生成時間、画面までの実回線、出力機器の遅延は含まない。

| 一覧順 | 句確定 | text 送信 | 先頭 PCM | Web 再生開始 | 合成完了 | 再生済み応答 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 女性声 | 0 ms | 86 ms | 148 ms | 168 ms | 216 ms | 1,234 ms |
| 男性声 | 0 ms | 29 ms | 91 ms | 114 ms | 193 ms | 1,717 ms |

送信から先頭 PCM までは両方 62 ms。先頭 PCM から再生開始までは順に 20 ms、23 ms。合成終了の 48 ms、79 ms 前に再生を開始できた。各 1 件の観測で、後の声ではソケットを再利用できる。再生開始は AudioContext が予約時刻に達した後に Web が通知した時刻、再生済み応答は最後のサンプルの終了後に API が通知を受理した時刻。別途、話し方判定を含めない初回の計測では再生開始まで 125 ms、88 ms だった。

- 両声で ready の発話 ID、モデル、声、24,000 Hz、1 ch、s16le、速度 1.4 と終端のサンプル数を照合した。再生側は 1.0 倍速。先頭 PCM で取り消した後、次の WebSocket 発話を最後まで受信できた。
- 両声で HTTP PCM と REST WAV を確認した。WAV ヘッダーは 24,000 Hz、1 ch、16 bit。以前の合成サービスを直接指定できる公開 selector は確認できず、当該サービスの実接続は未確認。旧設定・従来の要求形式・資格情報の分離は固定試験で検証した。
- 再現は `EUMENES_LIVE_SPEECH=1 bun test ./spec/verification/streaming-speech-2026-12-13/live.test.ts --timeout 65000`。フラグは実行の有効化専用。接続先は settings domain の読取り専用操作から取得し、本文・PCM・資格情報は出力しない。

## 固定試験とブラウザー

- 先頭 PCM だけで開始し、後続 PCM と終端が保留されても開始したことを字幕と Web Audio コールバックで確認した。後続を解除しても末尾再生まで再生済み通知を出さない。中断時は現在と予約済みの音を止め、遅延 PCM と旧世代を破棄する。音声手番で WAV 再取得が発生せず、チャットでも同一区間の WAV を送らない。
- 固定試験で累積回答の既読部分と未確定部分、画面の権限・重複、世代、途中取消と次発話、取消終端欠落時の再接続、失効時の再 claim と声一覧更新、busy、429、サンプル数不一致、HTTP の奇数バイト、辞書と日英の経路、旧設定保持、WAV への明示的な変更を確認した。
- `bunx playwright test tests/browser/run-speech.spec.ts tests/browser/voice-response-prefetch.spec.ts tests/browser/voice-detector.spec.ts --reporter=list` は消音 Chromium で 18 件通過。割り込み指示から予約分を含む停止コールバックまで、音声手番 0.6 ms、チャット 2.0 ms。前の個別実行ではそれぞれ 0.4 ms、1.4 ms。これは画面内で取消を受けてからの時間で、発話検出や物理スピーカーの停止までの時間は含まない。
- `bun run dev:apply` で API と Web の反映を確認。開発用 Web を消音 Chromium で開き、保存済みの読み上げ先が LARM、自動読み上げと割り込みが有効、方式の初期選択が WebSocket、声の一覧が既定を含む 3 項目、旧キャラクターと速度が操作不可であることを確認した。設定変更の保存は行っていない。
- 実機器でのマイク・スピーカーによる 3 往復は未実施。利用者の端末で冒頭の聞こえ、割込み時の残響、次応答への混入、字幕・口形と音の同期を確認する。実機受入済みとはしない。

## 検証コマンド

```sh
bun run verify -- --domain voice-dialogue --domain live-voice --domain audio --domain inference --domain dialogue --domain delivery --domain tts-dictionary --domain larm --domain settings --domain capabilities
bun run toolchain:bundle -- check api/domains/capabilities/bundles/settings.speech-transport.bundle.json
bunx vitest run web/src/domains/settings-data/voice-settings-artifacts.test.tsx web/src/workspace/{SpeechModelSelect,useVoiceDraft,useScreenPresence,ConversationComposer}.test.tsx
bun test ./api/domains/conversation/test
```

対象 10 領域の verify は Bun 2,332 件、Web 240 件通過。実接続等を含む 2 件は skip。選択外の既存・並行変更について境界、規模、整形、lint の警告が計 7 件残った。今回の変更ファイルを指定した lint は通過。音声設定とワークスペースの補足試験は 26 件通過。設定の bundle は登録済み。重複する試験があるため件数は足し合わせない。

別途、conversation も含めた最初の 11 領域の検査は、別変更の `dialogue/retire-parametric3d` が `api/application/migrations.test.ts` の命名規則を満たさず、検査中のソース変更も検出して無効となった。該当する移行コード・検査は変更せず、conversation 自身の固定試験は 50 件通過した。

## 変更ファイル

- `api/domains/capabilities/bundles/` — `settings.speech-transport.bundle.json`
- `api/domains/inference/contracts/` — `index.ts`
- `api/domains/inference/` — `index.ts`
- `api/domains/inference/service/` — `configured-larm.ts`, `execute-types.ts`, `execute.ts`, `request-operations.ts`, `voice-access.ts`
- `api/domains/inference/test/` — `inference-speech.test.ts`, `speech-lane.test.ts`
- `api/domains/larm/contracts/` — `index.ts`, `voices.ts`
- `api/domains/larm/service/` — `acquire-provider.ts`, `connect.ts`, `index.ts`, `infer.ts`, `profile-retention.ts`, `provider-leases.ts`, `speech-options.ts`, `speech-pcm.ts`, `speech-providers.ts`, `speech-socket.ts`, `speech.ts`, `with-provider.ts`
- `api/domains/larm/test/` — `speech-stream.test.ts`
- `api/domains/settings/contracts/` — `index.ts`
- `api/domains/voice-dialogue/contracts/` — `index.ts`, `pcm.ts`
- `api/domains/voice-dialogue/controller/` — `index.ts`, `run-speech.ts`
- `api/domains/voice-dialogue/service/` — `index.ts`, `input.ts`, `pcm-clause.ts`, `response-events.ts`, `run-speech-session.ts`, `run-speech.ts`, `speech-queue.ts`, `speech-state.ts`, `synthesis.ts`, `turn-output.ts`, `turn-pcm.ts`
- `api/domains/voice-dialogue/test/` — `response-events.test.ts`, `run-speech.test.ts`
- `client/` — `run-speech.ts`, `voice-dialogue.ts`, `voice-response.ts`
- `docs/` — `larm.md`
- `spec/` — `streaming-speech-2026-12-13.md`
- `spec/verification/streaming-speech-2026-12-13/` — `README.md`, `live.test.ts`, `player.ts`
- `tests/browser/` — `run-speech.fixture.tsx`, `run-speech.spec.ts`, `voice-response-prefetch.fixture.tsx`, `voice-response-prefetch.spec.ts`
- `web/src/domains/audio/controller/` — `pcm-playback.ts`, `playback-output.ts`, `playback-trace.ts`, `playback.ts`
- `web/src/domains/audio/` — `index.ts`
- `web/src/domains/settings-data/` — `settings-definitions.fixture.ts`, `settings-rules.ts`, `settings-screens.ts`, `useVoiceTools.ts`, `voice-settings-artifacts.test.tsx`
- `web/src/domains/voice-dialogue/hooks/` — `automatic.ts`, `chunk-player.ts`, `index.ts`, `input-commit.ts`, `pcm-receiver.ts`, `play-clause.ts`, `playback.ts`, `replay.ts`, `response-audio.ts`, `response.ts`, `run-speech-source.ts`
- `web/src/workspace/` — `useWorkspace.ts`

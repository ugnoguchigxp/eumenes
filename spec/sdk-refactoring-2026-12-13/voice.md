# VO　通常音声と Live を接続する

[分担](sessions.md) ／ [IF の公開型](inference.md) ／ [Audio](audio.md) ／ [検証](release.md)

**完成像**　音声の認識だけ、音声の合成だけ、Web での録音だけを個別に試験できる。`voice-dialogue` は、どの発話から始まり、どの回答をどの画面へ届けるかを追跡する。Live は[既存の別経路](../../docs/live-voice.md)を維持する。

## VO1　発話から保存までを固定する

[音声入力の設計](../.archived/asr-input-session-redesign-2026-11-15.md)と [input.ts](../../api/domains/voice-dialogue/service/input.ts#L55) を照合する。合成 WAV、固定時計、遅延応答の代役で発話 ID、session、世代、順番、手入力、取消、各 ASR 要求と回答の紐付けを記録する。無音、先行分との結合、遅い認識、手修正、購読切断、再接続の結果を固定する。

IF3 の後、入力収集は ASR の必要な操作に絞る。認識の完了後に現行世代と状態を再確認し、採用根拠と準備済み入力を同じ writer で保存する。認識成功時に常に自動送信する API は設けない。音声の後に本人が修正した文章を上書きしない。

## VO2　読み上げを分ける

| 入口 | 維持する契約 |
| --- | --- |
| [音声手番の合成](../../api/domains/voice-dialogue/service/synthesis.ts#L44) | 句番号、要求の親、採用時の手番と設定、公開の可否を照合 |
| [通常回答の読み上げ](../../api/domains/voice-dialogue/service/run-speech-session.ts#L158) | 回答の世代と要求 ID を再照合。旧世代の音声断片を配信しない |
| [再読上げ](../../api/domains/voice-dialogue/service/replay-playback.ts)・サンプル | 設定の適用範囲、停止、既存の重複排除と画面の所有権を保つ |
| [画面の出力](../../web/src/domains/audio/screen-output.ts) | 通知と読み上げを重ねない。機器交換時と終了時の解放は AU |

合成の実行順は IF の共有レーン、回答内の句の公開順は `speech-queue.ts`、画面選択と割込みは VO、再生は Web の責務。[言語を問わず同じ TTS を使い](../single-tts-2026-12-15.md)、読み方辞書、配信情報、聞き終わった位置を維持する。公開条件が異なる呼出しをまとめて無条件に合成済みと扱わない。

## VO3　Web と Live の接続・撤去

[画面の組立て](../../web/src/workspace/useWorkspace.ts#L173)と[Live 連携](../../api/application/media/live-bridge.ts)で、共通の出力制御を使う。通常音声と Live の切替、複数画面、取消後の遅延断片、画面切断後の所有権を確認する。既存の SSE と `client/` の API を保持する。利用側ごとに不要な全機能型の受渡しを除き、現行の権限・世代確認は残す。

### 受入

- 部分　`bun test ./api/domains/voice-dialogue/test/settings-input.test.ts ./api/domains/voice-dialogue/test/run-speech.test.ts ./api/domains/inference/test/speech-lane.test.ts`。同時合成は既存レーンで最大1件、取消後の遅延採用0件。
- 結合　`bun run verify -- --domain voice-dialogue --domain live-voice --domain audio --domain inference --domain dialogue --domain delivery --domain tts-dictionary`。`bun test ./api/application/media/live-voice.test.ts` で通常音声の二重発行0を確認。
- 通し　消音した `tests/browser/voice-input.spec.ts`、`voice-response-prefetch.spec.ts`、`voice.spec.ts`、`live-voice.spec.ts` を個別指定する。画面を二つ開いたときの読み上げ重複、Live 終了時のマイク自動再開を各0件とする。
- 実接続と実機器は別記。音を出すのは本人が開いた Eumenes の Web 画面だけ。機器3往復が未了ならそのまま記録する。復帰は IF と VO の対応する配線、AU 変更時は Web ビルドも同じ版にそろえる。

# AU　Audio の信号処理とブラウザーの責務

[分担](sessions.md) ／ [利用側 VO](voice.md) ／ [共通契約](contracts.md)

**方針**　初回は `web/src/domains/audio/` 内で境界を確定する。音声 SDK を使うためにマイクやスピーカーを所有するプロセスを増やさない。別配布は AU3 の判定後に決める。

## AU1　比較用の入力を作る

[通常録音](../../web/src/domains/audio/controller/index.ts)、[発話検出](../../web/src/domains/audio/controller/speech-detector.ts)、[Live PCM](../../web/src/domains/audio/live-pcm.ts)で、入力レート、変換先、フレームの端数、無音の扱い、状態を次の呼出しへ渡す条件を確認する。`createResampler` と Live 用 `resampler` の出力・内部状態の違いを先に測る。

固定した無音、単一インパルス、振幅上下限、フレームをまたぐ波形を使う。入力を一括で渡す実験と分割して渡す実験を旧・新の各経路で実施し、サンプル数、PCM 列、WAV ヘッダー、区間の開始・終了・破棄を記録する。VAD は既存の分類器代役に同じ系列を与える。

## AU2　移すものと残すもの

- 型付き配列と変換状態だけで成立する PCM 変換、レート変換、WAV エンコード、分類結果からの区間処理を小さい単位で公開する。切断・フラッシュ・末尾の余りの扱いも契約に含める。
- DOM、AudioWorklet、モデルの読み込み、マイク許可、出力機器の選択、再生画面、通知との排他、口形、React の状態は Web に残す。VAD を読み込めない場合の現行の開始拒否を維持する。
- 同じ入力仕様・状態遷移で一致すると証明できた重複だけを除く。変換の丸めや遅延が異なる場合は、それぞれの処理を保持する。音質変更、VAD 閾値変更、別の再生手段は対象外。

## AU3　独立配布の判断

画面と Eumenes の依存なしで変換を使えること、通常音声と Live で契約の差を明示できること、他の利用先または単独評価の利点があることを示す。条件がそろえば配布案を出し、合意後に H と受け入れる。そろわなければ内蔵 SDK として完了できる。Web の公開入口と Worklet のビルドを常に残す。

### 受入

`bunx vitest run web/src/domains/audio/test/audio.test.ts web/src/domains/audio/test/speech-detector.test.ts web/src/domains/audio/test/screen-output.test.ts` → `bun run verify -- --domain audio --domain voice-dialogue --domain live-voice --domain conversation`。VO が `tests/browser/voice-detector.spec.ts` と `tests/browser/voice-media.spec.ts` を個別に消音実行する。ブロック境界ごとの新旧一致、検出失敗・機器喪失時の状態、停止後の出力0を確認する。差が残る経路は旧実装を保つ。

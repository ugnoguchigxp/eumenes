# Eumenes 作業規則

## 共通の決まり

ほかのリポジトリと同じ文。変えるときは、そろえて変える。

- サーバーを起動・停止・再起動しない。動いているサーバーの reload は、apply スクリプト（`bun run apply`、`bun run dev:apply` など、そのリポジトリにある物）で得られる。検証のためなら、同意を取らずに apply を走らせ、検証を続けてよい。サーバーが動いていなければ、起動せずに報告する。
- 作業中は、変えた所に関わる試験だけを走らせる。全部の試験は、push の前、共通部分を変えたとき、頼まれたとき、そのリポジトリの完了条件にあるときに、最後に1回だけ走らせる。落ちたら、落ちたファイルだけを走らせ直す。
- 重い試験を同時に2つ走らせない。`--parallel` には数を付ける。
- 同じ検証を3度やって通らなければ、そこで諦め、作業を止めて報告する。
- 完了報告は、何が完了したかを端的に書く。

## Eumenes の決まり

- ユーザーが明示的に依頼した場合を除き、新しい作業ブランチを作成せず、mainで作業する。
- apply は `bun run dev:apply`。反映できない場合は理由を報告する。
- ユーザーの明示依頼なしに、別の Codex チャットへメッセージを送らない。SAAA と `hono-standard` は参照専用とし、製品 DB・設定・秘密をコピーしない。
- 着手前に関連する計画書・設計書を確認する。計画書・設計書にないロジックや仕様変更を、自己判断でユーザーの明示的な許可なく導入しない。
- 大きな設計や既存の設計方針を変える改修は、必ず先に設計書にまとめ、ユーザーの合意を得てから実装する。実装後に文書を書き換えることで、無許可の設計変更を正当化しない。
- 既存の仕様・責務・判断方式を変えず、既存設計を満たすための不具合修正やパラメータ調整など、調整レベルの改修は許可された作業範囲内で進めてよい。新しい判断方式や優先順位、フォールバックの導入を、調整扱いで無断実装しない。
- domain の業務判断・SQL・試験を各 domain に置く。下位 domain は上位 domain を参照しない。複数 domain の保存は単一 writer の transaction と公開操作で行う。
- ツールチェーンの追加・改訂・移行はデータドリブン形式（bundle＋登録adapter）で行い、[登録と拡張の手順](docs/toolchain-extension.md)と[検証手順](docs/toolchain-extension-verification.md)に従う。作業順の要約は `.claude/skills/data-driven-toolchain/SKILL.md`。UIが必要な場合は、登録手順のDesignSystem・OpenUI・Artifactの追加手順も参照する。
- Web と CLI は API を使い、DB を直接開かない。LARM credential は backend 内に留め、古い結果を取消後に採用しない。
- 音楽・読み上げ・通知音などの可聴出力は、利用者が開いている Eumenes の Web 画面のブラウザー内だけで行う。backend・CLI・常駐処理は音声の生成・保存・配信までとし、OS の再生コマンドや別の再生プロセスから音を出さない。検証用の画面なしブラウザーは消音し、利用者の Web 画面を開かずに音を出す代替経路を設けない。
- 会話backendの再現・AIによるデバッグには、[CLI対話モード](docs/cli-chat.md#aiによる再現デバッグ)の `chat --json --conversation <検証用ID>` を使える。複数行の発言を順に送り、JSONLの `runId` から既存の実行照会・エラーレポート・ログへ進む。CLI専用の固定試験も同ページに記載する。画面・アーティファクトの描画・操作・音声の検証はWebや実機器で行う。
- LARM の接続先は SQLite に保存済みの設定を正本とする。接続先の環境変数を要求したり、利用者に同じ接続先を再確認したりしない。live 検証は backend の settings domain の読み取り専用操作を使い、テスト接続先は設定 API で保存する。
- 画像生成は、保存済みの LARM 接続先の catalog から capability `media.image.generate`（protocol `larm.image-generation.v1`）を持つサービスを発見して使う。profile 名・モデル名をコード・設定・手順に固定しない。サービス発見・確保応答の `services[].url` と `description` を確認し、手順は `docs/larm.md` に従う。参照画像編集は現行APIでは未対応。
- LLM・音声・画像・音楽の profile 名とモデル名は、コード（定数・分岐・既定値・エラーメッセージ）とファイル名に書かない。SQLite に保存した設定と、catalog から実行時に得た値だけを使う。
  - 例外（利用者の決定、2026-11-11）: Web の調べもの `web.note` のモデルは、会話の LLM 設定に関係なく Codex SDK の決まったモデルを使い、`api/domains/web-note/service/policy.json` の `model` だけに書く（`api/application/fixed-names.test.ts` の `decidedModelFiles`）。
- 検証は `bun run verify -- --domain <name>` を使い、変更の影響がある利用側 domain も選んで確認する。E2E は対象 domain の試験ファイルを明示して個別に実行する。`verify:all` にブラウザE2Eは含めない。fixture、live、実機器受入の結果を分けて記録する。
- 会話背景の景色（宇宙旅行・車窓・海中探索・散歩・飛行とその部品）は、このリポジトリでは直さない。隣の `../eumenes_background_theme` で直し、`bun run vendor:backdrops` で取り込む。手順は [docs/avatar.md](docs/avatar.md#景色を直すとき)。人物・光のリボン・メニュー・設定はこのリポジトリにある。
- 確認用・設計用の画像（スクリーンショット、撮影した絵、動画の一場面、画像生成した画面案）はリポジトリに載せない。git 管理外の `verification-reports/images/<記録名>/` に出し、ブラウザ試験では `tests/browser/evidence.ts` の `evidencePath` を使う。`spec/` の文書には画像を貼らず、確認した場面を文章で書く。
- 実装済み、検証済み、計画を区別する。実機器の3往復受入を通すまで音声 MVP の完成を宣言しない。
- 障害調査では `bun run logs -- --level warn` から始め、runId・jobId・HTTPの `X-Request-Id` で JSONL を絞る。手順は `docs/logging.md`。ログに会話本文・音声・認証情報・設定・Providerの生応答を渡さない。

## Cursor Cloud specific instructions

- 環境の `start` が `bun run dev` を起動する。API は `127.0.0.1:8787`、画面は `http://127.0.0.1:5173`。両方とも loopback だけで、`127.0.0.1` 以外の host は拒否される。すでに応答しているプロセスは停止・再起動しない。
- Bun 1.4.3 は `/usr/local/bin/bun` を使う。ログインシェルは `~/.bashrc` を読まない。
- `EUMENES_API_TOKEN` が空なら `data/keys/api.token` に生成される。LARM 未登録の `base_url_unconfigured` は、設定アーティファクトで接続を保存するまでの通常状態。接続先の環境変数は要求しない。

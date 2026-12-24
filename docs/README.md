# docs 索引

プロジェクトの README は [../README.md](../README.md)、計画書・設計書は [../spec/README.md](../spec/README.md) にあります。

## 起動・運用

| 文書 | 内容 |
| --- | --- |
| [setup.md](setup.md) | 起動の詳細。API token、LARM、TTS、VOICEVOX の環境変数と起動後の動作 |
| [settings.md](settings.md) | 設定アーティファクト(会話・AIと接続・音声と入力・表示・記録)とサービスの試用・自己診断 |
| [cli-chat.md](cli-chat.md) | CLIの対話モードとAIによる再現・デバッグ。会話共有、JSONL、実行IDからの追跡、固定試験 |
| [agency.md](agency.md) | 会話エージェント（always-on の agenda）の設定変更と host の作り直し、背景のパスの記録、対象の解決、agenda の思考の会話欄表示 |
| [assignments.md](assignments.md) | 担当への依頼と結果の報告。`delegate` → 依頼項目 → 状態の `assignments` → `delegate` の `assignment`（回答・変更・取消） → 作業報告メモ。確認なしの起動、規則、起動時の TODO の閉鎖、検証 |
| [realtime.md](realtime.md) | SSE 通知と再接続の仕様、定期取得をしない方針 |
| [larm.md](larm.md) | LARM の接続、claim、予算、session 構成 |
| [logging.md](logging.md) | JSONL ログの保存先・相関 ID・障害調査の手順 |
| [memory.md](memory.md) | 記憶担当(steward)：step と実行単位、依頼キュー、忘却の範囲、判断記録の見方、Seed候補の導入。記憶系の作り直しの即時の層（明示の依頼の反映） |
| [dialogue.md](dialogue.md) | 会話の `memory` ツール（`ref`・`quote`・`memory`、結果の `status`・`reason`）、短い参照、`## State` の予定・目標の欄、対象の解決のポート |
| [google-accounts.md](google-accounts.md) | Googleアカウント1件の接続・再接続・解除。Calendar・Gmailと実アカウント受入は対象外 |

## 構造・検証

| 文書 | 内容 |
| --- | --- |
| [domains.md](domains.md) | domain の一覧・依存・公開入口(自動生成)、所有試験、migration の規則、音声 MVP の所有境界 |
| [verification.md](verification.md) | verify / verify:live / ログの使い分けと現在の限界の詳細 |
| [performance.md](performance.md) | 代表条件の性能予算（暫定）と再実行可能な測定手順 |
| [operations.md](operations.md) | 保守・障害対応・保全の手順（継続性） |
| [acceptance.md](acceptance.md) | 音声 MVP の受入記録(fixture、live、実機器の区別) |
| [nl-acceptance.md](nl-acceptance.md) | 自然言語UI受入。固定Playwright回帰の上に足す層。タイマーpilotは未合格 |
| [saaa-provenance.md](saaa-provenance.md) | SAAA 参照元と教訓 |

## 調査・取得

| 文書 | 内容 |
| --- | --- |
| [toolchain.md](toolchain.md) | 会話からのツールチェーン(capabilities・tool-runtime・agent-runtime・toolchain-history) |
| [会話前の Ruri 意図判定の廃止記録](../spec/.archived/intent-gate-design-2026-10-29.md) | 2026-11-05に旧意図判定を撤去。後続の独立 Router は2026-11-21に撤去 |
| [toolchain-extension.md](toolchain-extension.md) | 追加の種類ごとの変更箇所・最小登録例・revision更新・登録漏れの確認手順 |
| [toolchain-extension-verification.md](toolchain-extension-verification.md) | ツールチェーン追加の段階別検証・停止条件と2026年10月11日の基準記録 |
| [web-research.md](web-research.md) | llm-fetch による Web 取得、保存と期限、検索地域 |
| [Web検索 実装目標](../spec/.archived/web-search-target-2026-10-11.md) | Web検索経路の目標仕様と現行との差分(計画) |
| [ツールチェーンの旧設計](../spec/.archived/toolchain-set-routing-design-2026-10-12.md) | 2026-10-12時点の定形セット・候補検索・選択の記録・手順キャッシュ |

## 委任タスクとコーディング

| 文書 | 内容 |
| --- | --- |
| [delegated-tasks.md](delegated-tasks.md) | 委任タスクの基盤 |
| [coding-runner.md](coding-runner.md) | Codex SDK runner（`packages/coding-runner`） |
| [kanban.md](kanban.md) | タスクボードの廃止範囲と保存済みの作業記録 |
| [terminals.md](terminals.md) | Claude Code 画面と会話からの直接依頼 |

## 発話態度判定とベンチマーク

| 文書 | 内容 |
| --- | --- |
| [decision-benchmark.md](decision-benchmark.md) | 判断モデルのベンチマーク(Python Script) |
| [ruri-collection.md](ruri-collection.md) | System One による発話態度判定の収集・レビュー・export |
| [ruri-verification.md](ruri-verification.md) | 発話態度判定の Ruri 互換と収集機能の検証記録（2026-10） |

## 制作・観測・UI

| 文書 | 内容 |
| --- | --- |
| [openui-artifact.md](openui-artifact.md) | OpenUI Artifact |
| [images.md](images.md) | 画像生成・一覧・削除 |
| [avatar.md](avatar.md) | 会話のアバター（3Dモデルと動き、表示調整、AIメイドさんの服装、「背景テーマ」メニューとその設定、人物と背景を別々に選ぶ2つの「シェーダー」、背景色と画像、テーマ「光のリボン」と、宇宙旅行・車窓・海中探索・散歩・飛行の選び方と設定、散歩でアバターと一緒に歩く、景色を直して取り込む手順）。景色の見え方は[themes.md](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/docs/themes.md)（別のリポジトリ） |
| [avatar-parts.md](https://github.com/ugnoguchigxp/eumenes_background_theme/blob/main/docs/avatar-parts.md)（別のリポジトリ） | 背景テーマを組み立てる部品（空・雲・山・水・木・岩・建物・錆と付着・草と花・道・砂丘・魚群・海の生き物・鳥・巨大都市の通り・石造りの古い町・回る輪の町・宇宙船・時刻と天候・雨と雪）。渡すものと返るもの、最短の例、見本の絵 |
| [model3d.md](model3d.md) | インスタント3Dモデル（LARMの3D生成・保存済みモデルの検索・表示・変更・削除）。実LARMの受入は未実施 |
| [browser.md](browser.md) | ブラウザ（Braveのタブへの接続・ページ操作・撮影。Playwright MCP Bridge、Braveのパス、接続の手順、確定操作とページ由来の値の承認、保護のため停止したタブ、プライバシー）。実機のBraveの受入は未実施 |
| [chat-images.md](chat-images.md) | チャット入力へのJPG・PNG・BMP添付 |
| [scratch.md](scratch.md) | 一時ファイル（共有）。添付・長い貼り付け・担当の書出しに `a<n>` を付けて担当間で受け渡す、起動中だけの置き場（2 GiB）。`resource.read` の `offset`、`scratch.write`、添付画像から3D。実LARM・実機器は未確認 |
| [excalidraw.md](excalidraw.md) | Excalidrawの編集・保存・再表示 |
| [object-recognition.md](object-recognition.md) | 静止画・短い動画の物体検出 |
| [ocr.md](ocr.md) | 画像・短い動画のOCRと補正案。実gateway・実カメラは未受入 |
| [backgrounds.md](backgrounds.md) | 背景の切替、Three.js描画基盤、Dotsのモデルを組み込む方法 |
| [othello.md](othello.md) | オセロ（利用者とAIの対局。合法手・反転・パス・終局と勝敗、深さ4の探索AI、保存と登録、検証） |
| [chess.md](chess.md) | チェス（利用者と探索AI・会話の対局。合法手・キャスリング・アンパッサン・成り・終局、深さ3の探索AI、会話からの着手と会話との対局、保存と登録、検証） |
| [drop-duel.md](drop-duel.md) | ぷにぷにドロップ（利用者とエージェントのリアルタイム対戦。タイトルアニメーション、ルール・お邪魔の相殺、エージェントの側を操作する決定モデル、局面ごとに会話が話す通知、保存と登録、検証） |

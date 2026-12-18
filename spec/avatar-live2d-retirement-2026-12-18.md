# 会話背景の桃瀬ひよりとLive2D専用機能の廃止

2026年12月18日　利用者合意済み。実装済み。

## 目的と利用者への影響

Live2Dを使う背景は桃瀬ひよりだけなので、モデルの選択肢と一緒にCubism SDKの組み込み、素材の別途配置、専用の描画処理を廃止する。[3Dアバター](avatar-glb-background-2026-12-17.md)の2体とSpatialを会話メニューと「表示」設定の両方に残す。会話の人格や音声の選択は変えない。

新しい既定はAIメイドさんとする。表情や口パクのある背景を維持でき、同梱の3Dモデルのうちファイルが小さい。初回取得の対象は現在のひよりの素材一式（約4.7 MiB）からAIメイドさんのGLB（約50 MiB）へ大きくなる。Midnightは約64 MiB。いずれも手元のファイルサイズで、通信時間の計測値ではない。

| 保存済みの会話背景 | 更新後の表示 |
| --- | --- |
| 初回・未設定、桃瀬ひより（`live2d-hiyori`）、旧「光の妖精」（`light-fairy`） | 新しい既定 |
| AIメイドさん、Midnight、Spatial | 選択をそのまま復元 |

## 変更範囲

- [設定の契約](../api/domains/settings/contracts/index.ts)と[保存済み設定の移行](../api/domains/settings/repository/migrate-stored.ts)で既定を揃える。旧値からの移行は繰り返しても結果を変えない。背景色・保存画像・リボンの強さ、3Dモデルごとの構図とシェーダーを維持する。ひよりの構図は3Dへ転用しない。
- [表示設定の定義](../api/domains/capabilities/bundles/settings.spatial.bundle.json)は既存の設定アダプターで `settings.display@15` を追加する。旧版の本文は変更しない。旧版の検証と旧設定の読込みに要る識別子だけを互換用に残す。現行の画面・説明・検索用テキストからLive2Dを外し、旧画面からも廃止した背景を有効にできないことを確認する。
- [会話背景](../web/src/components/ConversationBackground.tsx)から専用の先読みと描画経路を外す。`web/src/domains/avatar/live2d/` の表情、待機、モーション、ポーズ補間、ひより用の拡大・表示・クレジットを削除する。`vendor/live2d/` と `web/public/live2d/` のSDK、シェーダー、付属文書、専用の検査と除外設定も整理する。
- ひより名義の共通描画部品と表示調整、CSSは3Dでも使っている。共通の名前に改め、描画の停止・再開と破棄、背景色・画像、[光のリボン](avatar-reactive-backdrop-2026-12-18.md)、シェーダー、[感情表現](avatar-emotion-priority-2026-12-18.md)、読み上げとLive音声の口パクを維持する。Spatialと音声の再生経路は変更しない。
- 手元の `web/public/live2d/hiyori/` のモデル実体はGit管理外で、現在はビルド先にも複製される。実装時は元の素材をGit管理外の `artifacts/retired/` 配下へ上書きせず退避し、公開先と新しいビルドから外す。ほかの開発環境でも旧素材を公開ディレクトリから外す手順を記載する。

## 完了条件

1. 設定の移行、3Dの構図と音声・感情連動を固定試験で確認する。旧版の定義を維持したまま新規環境・更新環境で新版が有効になり、再登録しても変わらないことを確認する。
2. 対象ドメインと利用側の検証、Webビルドを行う。配布物にひよりのモデル・Cubism SDK・専用シェーダーを含めず、起動や切替時にLive2Dへの通信を行わない。
3. ひよりを使っていた共通機能の試験は3Dに移す。消音Chromiumで3択の一致、選択の保存と復元、選んだモデルだけの取得、切替時の解放、調整・背景・リボン・口パク、読込失敗時の会話継続を確認する。固定入力での結果と実機器での受入は区別する。

## 実装と検証結果

表示設定は `adapter:settings@1` で `artifact:settings.display@15` を有効にした。第14版までの定義は変更していない。ひよりの素材17ファイルを手元の `artifacts/retired/2026-12-18/hiyori/` に退避し、移動前後で各ファイルのSHA-256が一致した。型検査とWebビルドは成功し、配布物にLive2Dの素材とSDKは含まれない。

- 固定試験では `bun run verify -- --domain avatar --domain background --domain settings --domain capabilities --domain audio` が通過した。Bunは463件成功、1件スキップ、Webは203件成功。別途、会話画面を含むWeb試験244件も通過した。件数には重複がある。
- 消音Chromiumで `avatar-control`、`avatar-view`、`avatar-emotion`、`avatar-ribbons` の計14件が通過した。実際のGLBと固定入力で、切替・解放、構図の復元、背景画像、感情表現、口パク、モデル取得失敗時の動作を確認した。
- `bun run dev:apply` で開発環境に反映した。消音Chromiumで会話メニューと表示設定の3択が一致し、切替・再読込で選択中のGLBだけを取得し、Live2Dへの通信がないことを確認した。利用者の設定を変えないよう、切替に伴う保存と再読込はブラウザー内で模擬した。テスト用サーバーを起動するE2E、外部の音声サービスと実機器での受入は行っていない。

### 変更前から残る検査の失敗

`conversation` を加えた検証は、移行ID `dialogue/retire-parametric3d` が[命名規則の試験](../api/application/migrations.test.ts#L443)に合わず失敗した。`bun run bundle:check` でも、入口と初期読込全体のgzipサイズが上限を超えた。どちらも変更前の `b9c9651e` で再現した。入口は58,539 Bから58,326 B、初期読込全体は320,757 Bから325,097 Bになった。後者の測定には並行作業の変更も含む。判定条件は変更していない。

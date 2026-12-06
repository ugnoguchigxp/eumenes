# 光の精霊の撤去とLive2Dの標準化

2026-12-06 JSTに合意。光の精霊は、会話画面で「光の妖精」と表示されていた背景を指す。ソースと素材を棚卸しし、実装前の開発環境を読み取り専用APIで確認した。

## 完了時の画面と設定

会話画面の背景メニューと設定の「表示」で、桃瀬ひより（Live2D）を先頭・既定とし、Spatialも選べる。光の精霊の背景と「アニメーション」試写タブを終了する。Live2Dは既存の口パク、表情、公式モーション、構図、背景色と背景画像を使う。Spatialを使う環境では、保存済みの選択と監視表示を引き継ぐ。[会話の背景](../../docs/avatar.md) · [Spatialの表示](../../docs/backgrounds.md)

| 切り替え前の設定 | 切り替え後 |
| --- | --- |
| 新規、または `general.background` が未設定 | 桃瀬ひより（Live2D） |
| 光の妖精 `light-fairy` | 桃瀬ひより（Live2D）へ移行 |
| 桃瀬ひより `live2d-hiyori` | 桃瀬ひより（Live2D）。保存済みの構図・色・背景画像も復元 |
| `spatial` | Spatial。保存済みの監視背景の調整値も復元 |

モデル素材の欠落やWebGL初期化失敗時は、Live2Dの既存の案内と背景を表示する。会話入力・音声・設定を引き続き使え、背景メニューからSpatialを選べる。選択値は利用者の操作で更新する。[Live2Dのエラー表示](../../web/src/components/domains/conversation/HiyoriAvatarBackground.tsx#L192)

## 影響範囲の計測

| 対象 | 現状の実測と根拠 |
| --- | --- |
| 専用の描画・試写・試験 | **45ファイル、6,878行**が撤去候補。精霊描画ディレクトリ36ファイル（動作JSON 18点を含む）、DesignSystemの試写部品4ファイル、背景と試写のReact部品・各試験、専用の再生試験の計5ファイル。合計には試験7ファイルと専用の文書・ライセンスを含む。[精霊描画の旧設計](../.archived/light-spirit-skeletal-animation-plan-2026-10-14.md) |
| 専用ファイル外の直接参照 | **32ファイル**。Web 13、API 6、共有パッケージ5、ブラウザー試験4、現行文書4。旧版を含むbundleなど、参照を保持する箇所も含む。 |
| 利用者が触る入口と既定値 | 背景の選択入口は **2か所**、試写タブは **1か所**。現行の既定値はbackendの初期設定、Webの会話画面と背景メニュー、表示の定義の **4か所**にある。[初期設定](../../api/domains/settings/service/index.ts#L77) · [会話画面](../../web/src/workspace/ConversationPanel.tsx#L54) · [背景メニュー](../../web/src/domains/settings/index.tsx#L328) · [表示の定義](../../api/domains/capabilities/bundles/settings.spatial.bundle.json#L2217) |
| 公開済みの設定定義 | `settings.display` **7版（@6〜@12）**に `light-fairy` があり、そのうち **5版（@8〜@12）**に試写viewがある。現在公開中は **@12**。設定を保存する `schema:settings-apply@4` は表示以外も含めて **5 bundleに26参照**ある。[設定bundle](../../api/domains/capabilities/bundles/settings.bundle.json) · [表示bundle](../../api/domains/capabilities/bundles/settings.spatial.bundle.json) |
| ブラウザー回帰 | **4ファイル**が精霊を直接参照する。[背景切替](../../tests/browser/backgrounds.spec.ts) · [表示設定](../../tests/browser/settings-data-driven.spec.ts) · [音声](../../tests/browser/voice.spec.ts) · [タイマー](../../tests/browser/timers.spec.ts) |
| Live2D素材 | 開発checkoutのモデル定義と参照素材は **16ファイル、4,913,635バイト、欠落0**。そのうちモデルの初期読み込みに使う **6ファイルは4,790,438バイト**。ファイルの実サイズで、SDK・shader・圧縮後の転送量は含まない。モデル素材はGit管理外のため、別のcheckoutでも動くことを前提にできない。[配置手順](../../docs/avatar.md#桃瀬ひよりのモデルの置き場所) · [読み込み処理](../../web/src/domains/avatar/live2d/load.ts#L51) |

計測は2026-12-06時点のmainの作業ツリー（HEAD `3101f0db`）で実施。専用ファイルの行数は素材JSON・空行を含む。直接参照は追跡済みの `api`、`apps`、`client`、`docs`、`packages`、`scripts`、`tests`、`web` のソース・定義・文書を検索し、ファイル単位で数えた。検索語は `light-fairy`、`light-avatar`、`light-spirit`、`LightAvatar`、`LightSpiritLab`、`avatar-motion-lab`、`createAvatarPlayback`、「光の妖精」、「光の精霊」。集計範囲は専用45ファイル、生成物、公開素材を除いたもの。設定の移行・再送処理などの間接参照も下記の実装と検証に含む。

実装前は開発環境1件の `GET /api/settings` と `GET /api/toolchain-artifacts` がともにHTTP 200で、保存値は既に `live2d-hiyori`、公開版は `artifact:settings.display@12` だった。他の環境での設定の分布は未計測。

## 実装順

1. **保存値と再送の互換を用意する。** settings domainの既存の保存文書移行を使い、欠落または `light-fairy` の背景値を `live2d-hiyori` にそろえる。保存済みのSpatial、Live2D、背景色・画像など、背景の選択値以外の設定は既存の処理で読み書きする。旧画面や旧クライアントの `light-fairy` は互換入力として受理し、保存と返却には移行後の値を使う。既存の `settings_requests` は入力digestで同一リクエストを照合した後に、再送結果の背景値だけを現在の値へ変換する。異なる入力を同じrequestIdで送った場合の拒否とrevision競合を試験する。[保存文書の移行](../../api/domains/settings/repository/migrate-stored.ts#L31) · [設定保存と再送](../../api/domains/settings/service/apply.ts#L26)
2. **既定と表示の公開版をそろえる。** 現行の背景型・メニューには Live2D とSpatialの2値を使い、Webの会話・メニュー・下書き条件が同じ既定値を参照する。背景選択の確定後にLive2Dの読み込みを始め、保存済みSpatialでは初期表示でLive2D素材のリクエストが0件になるようにする。`settings.display@13` を既存bundleに追加し、アニメーションタブを外した設定フォームと字幕プレビューを既存の `form-preview` で表示する。保存、下書き、背景の既定へのリセット、Live2D背景色の表示条件を接続する。旧版の候補値もbundle検証の対象なので、保存互換の型と `document:settings@1` の項目検証は旧値を認識できる形で使う。[既存の表示UI](../../api/domains/capabilities/bundles/settings.spatial.bundle.json#L2092) · [旧定義の候補値検証](../../api/domains/capabilities/service/bundle-fields.ts#L137) · [Live2D背景色の表示条件](../../web/src/domains/settings-data/conditions.ts#L59)
3. **描画・試写の専用コードを撤去する。** Webの背景分岐、精霊モデル・素材、クリック反応、再生制御、CSS、DesignSystemの試写部品、Artifactホストからの試写登録を外す。固定された旧版7件は本文とdigestを保持し、旧試写viewの定義を読んだ場合は既存の「利用できません」表示を使う。旧公開版への直リンクは共通の扱いに従い、設定ハブの「表示」から現行版を開ける。Live2Dが参照する `AvatarCue`、発話の感情・モーション、TTS/Liveの音声解析は既存経路で受ける。Three.jsはSpatialと3Dモデル閲覧で使う。案内文書の現行手順と登録例を更新する。[試写ホスト](../../web/src/domains/toolchain-artifacts/ToolchainArtifactHost.tsx#L75) · [旧viewの案内](../../packages/artifact-ui/src/avatar-components.tsx) · [公開中の画面の解決](../../api/domains/tool-runtime/service/action-artifacts.ts#L67) · [発話とLive2Dの接続](../../web/src/workspace/ConversationPanel.tsx#L55)

## 検証と反映

| 順 | 確認内容 |
| --- | --- |
| 部分 | 新規、未設定、光の妖精、Live2D、Spatialの各入力で期待どおりの保存値を確認する。旧リクエストの再送とrevision競合、背景色と画像の保持、下書きで「既定に戻す」を押した際の背景色欄を確認する。 |
| 結合 | `bun run toolchain:bundle -- check api/domains/capabilities/bundles/settings.spatial.bundle.json`。新規と旧版登録済み環境の双方で @13 が一つだけ公開され、再登録が冪等で、旧版の本文とdigestが一致することを確認する。切替や設定保存の競合も確認し、`settings`、`capabilities`、`artifact`、`avatar`、`conversation`、`background`、`voice-dialogue` を `bun run verify -- --domain <name>` で検証する。共有部品とWeb buildも確認する。[既存の採用試験](../../api/application/settings/spatial-adoption.test.ts) · [bundleの検証手順](../../docs/toolchain-extension-verification.md) |
| ブラウザー | 対象specをファイル指定で実行する。精霊の専用試験は終了した機能と対応づけて整理する。Live2DとSpatialの切替を両入口から行い、保存・再読み込み・切替前のcanvasの解放を確認する。背景モード、モデル欠落時の会話と切替、口パク、表情、構図、色、背景画像とreduced motionも確認する。音声・タイマーの既存の受入条件は維持し、headlessは消音する。[avatar-control](../../tests/browser/avatar-control.spec.ts) · [avatar-view](../../tests/browser/avatar-view.spec.ts) |
| 開発反映 | 差分と固定試験を確認してから `bun run dev:apply` で移行・新しい表示定義・撤去をそろえて適用する。既存の開発画面で設定と背景を読み戻す。初回は同じブラウザーのキャッシュなし条件で、会話入力が使えるまでの時間、描画完了までの時間、素材の転送量を記録する。Spatial保存時はLive2D素材リクエスト0件を確認する。fixture、稼働環境、実機器の受入結果を記録し、実マイク・スピーカーでの音声受入を行う場合は既存の3往復条件を使う。 |

切り戻す場合は直前のコードを反映し、既存の公開APIで `settings.display@12` を再公開できる。移行済みの `live2d-hiyori` は直前版でも有効。光の妖精を選んでいた状態まで戻す場合は、表示版を戻した後に既存の設定操作で選び直す。[設定画面の版の再公開](../../api/domains/capabilities/controller/index.ts#L112)

## 実施結果（2026-12-06 JST）

- **実装**。専用45ファイルと試写の描画登録を撤去。設定の既存の保存経路を使い、光の妖精と未設定をLive2Dへ移行する。表示の公開版は `artifact:settings.display@13`。旧版7件の定義本文を元ファイルと照合し、旧版登録済みの環境でdigestが変わらないことも確認した。[表示の採用試験](../../api/application/settings/spatial-adoption.test.ts)
- **固定試験**。計画で指定した7 domainの `verify` とWebビルドが成功。設定の4種類の保存値、旧リクエストの再送、競合時の拒否、背景色と画像の保持を確認した。表示bundleの検査も通過した。domain検証の実行IDは `2026-12-06T12-34-53-204Z-21aa1653-59e8-4962-b495-69076d71c1aa`。
- **ブラウザー**。「表示」からSpatialへ、背景メニューからLive2Dへ切り替え、再読み込み後の保存値と切替前のcanvasの解放を確認した。Spatial保存時のLive2D素材リクエストは0件。モデル素材を404にしても、スマートフォン幅で会話入力とSpatialへの切替ができた。口パク・表情・構図・背景色・画像も確認した。音声は固定データを使い、ブラウザーを消音して実行した。[背景切替](../../tests/browser/backgrounds.spec.ts) · [素材欠落時の操作](../../tests/browser/voice.spec.ts#L62) · [Live2Dの制御](../../tests/browser/avatar-control.spec.ts) · [表示調整](../../tests/browser/avatar-view.spec.ts)
- **開発環境**。稼働APIでLive2Dの保存値と `@13` の公開を確認し、開発画面でも背景メニューと「表示」の2択、Live2Dのcanvasを確認した。キャッシュを無効にしたローカルChromiumの1回の計測では、ナビゲーション開始から入力可能まで551 ms、モデル描画まで2,836 ms。描画時点までに `/live2d/` 配下へ30件を取得し、転送量は5,169,125バイトだった。
- **追加で実行した試験**。「記録」と「AIと接続」のブラウザー試験3件は未通過。自然文でのタイマー依頼は固定モデルが担当を選べず未通過。ランチャーからタイマーを開いて保存する試験は通過した。[設定画面の試験](../../tests/browser/settings-data-driven.spec.ts) · [タイマーの試験](../../tests/browser/timers.spec.ts)

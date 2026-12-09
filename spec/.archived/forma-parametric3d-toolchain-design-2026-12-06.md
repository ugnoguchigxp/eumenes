# Forma パラメトリック3Dモデリング ツールチェーン設計（案）

状態: **合意済み・MVP 実装済み（2026-12-06）**。利用者が MVP 実装の開始を指示した。Forma の接続は Phase 0 のライセンス確認を受けて WASM 組込みから **CLI サブプロセス方式へ変更**した（§2、§8 に経緯と実測を記録）。実装結果と未実施項目は §11 に記録する。利用者向け手順は [docs/parametric3d.md](../../docs/parametric3d.md)。

関連: [登録と拡張の手順](../../docs/toolchain-extension.md)、[検証手順](../../docs/toolchain-extension-verification.md)、[インスタント3Dモデル](../../docs/model3d.md)（既存の LARM 画像→GLB 生成。本書とは別担当）

## 1. 目的と完了条件

Blender・GPU を使わず、AI が直接扱う 3D エンジン Forma で、寸法を指定できる部品・治具・小物を会話から作り、数値で検証して GLB／STL／3MF で持ち出せるようにする。名称はエンジン名や Blender に寄せず、機能で付ける。

| 依頼 | 完了条件 |
| --- | --- |
| 「直径80mmの円形台座に、4本の支柱とスマートフォンを固定する溝を作って」 | 専門担当が Forma スクリプトを生成・実行し、実測の外形寸法・溝寸法・体積・多様体（watertight）判定が検証結果として返る。指定寸法と合わなければ担当が自分で修正して再検証する |
| 「台座を直径90mmに変えて」 | 同じプロジェクトのスクリプトを改訂し、変更後の実測寸法で再検証する。旧版の成果物を上書きしない |
| 「さっきの台座を見せて」 | 保存済みプロジェクトを再生成せず Artifact 画面で表示する（回転・拡大・寸法と検証結果） |
| 「STLで出して」「Godot用にGLBで」 | 検証済みの版から書き出し、会話の成果物（`a<n>`）として開ける・保存できる |
| 「この部品を消して」 | 対象を特定し確認してからプロジェクトを削除する。書き出し済み成果物の扱いも合わせて示す |

対象外（Forma の kernel の性質と MVP の範囲）: ボーン／リギング、キャラクターアニメーション、有機的スカルプト、映像制作向けの仕上げ。STEP は平面ファセットのみ（NURBS・正確な円弧ではない）であることを書き出し時に明示する。Blender 連携（`.blend` bridge）は使わない。高度な造形が必要になったら GLB を外部へ渡すだけとし、製品内に Blender 依存を持たない。

## 2. 利用者が選んだ方式（2026-12-06）

| 論点 | 決定 | 理由 |
| --- | --- | --- |
| Forma の接続 | **Forma CLI をサブプロセスで実行する**（当初案の WASM 組込みから変更） | Phase 0 で `forma-3d@0.4.5` のライセンスが GPL-3.0-or-later と確定し、本体（MIT）への組込みは配布時の義務が問題になるため、利用者の判断で別プロセスのプログラムとして実行する方式にした。domain は Forma を import せず、検証済みスクリプトを標準入力で CLI へ渡し、JSON の観測と書き出しバイトだけを受け取る |
| 実行形態 | **session 型**（専門担当と複数往復） | 生成→inspect→寸法・多様体検証→失敗時に担当が自動修正、という往復が中核のため。`ui-compositions` と同じ型 |
| MVP の範囲 | **会話＋プレビュー画面＋書き出し** | 形状は数値だけでは判断できないため、Artifact 画面の 3D 表示・寸法／検証結果・書き出しまでを最初から含める |

接続の前提（[登録と拡張の手順](../../docs/toolchain-extension.md) §1「専用ランタイムへ委ねる担当」）: bundle やモデルの出力で接続先・実行コマンド・権限を指定できないようにする。Forma へ渡せるのは登録 adapter が検証したスクリプトとパラメータだけにし、任意コード実行の口を会話や画面に開かない。

## 3. 既存担当との分担

| 担当 | 入力 | 得意なこと | 寸法の正確さ |
| --- | --- | --- | --- |
| 既存 `model3d_studio`（LARM） | 文章・画像 | 有機的・見た目主体の GLB 生成 | 検証できない（生成モデル任せ） |
| 新規 `parametric3d_studio`（Forma） | 文章（寸法・形状の指定） | 部品・治具・家具・建物・小物・静的ゲームアセット。ブーリアン、溝・穴・支柱などの構成的形状 | 実測値で検証できる（本書の主眼） |

会話担当の振り分けは toolchain の `summary`・`useWhen`・`examples` で行い、発話の語句で振り分けるコードは書かない。両担当とも GLB を成果物にできるが、保存先・正本は domain ごとに分ける（既存 model3d の正本は LARM、新規の正本は Eumenes 側のプロジェクトとスクリプト）。

## 4. 全体構成

```
会話 → parametric3d_studio（toolchain, execution:"session"）
  → 専門担当（profile＋SKILL。Forma-Pipe スクリプトを作業文書として育てる）
  → binding:parametric3d.session@1 → adapter:parametric3d@1（session lifecycle）
  → parametric3d domain の公開操作（プロジェクト・スクリプト版・検証・書き出し）
  → forma-3d（WASM、backend プロセス内。外部プロセスなし）
画面: artifact:parametric3d.workspace@1 ← Web adapter（three.js 表示は既存 model3d の機構を再利用）
```

| 単位 | 置き場所 |
| --- | --- |
| domain（プロジェクト・スクリプト版・検証結果・書き出しの保存と公開操作） | `api/domains/parametric3d/`（新設。下位 domain は上位を参照しない） |
| Forma 実行（WASM の読込み、eval／inspect／書き出し、実行制限） | `api/domains/parametric3d/service/` 内の Forma port。エンジン差し替えが domain 外へ漏れない形にする |
| DomainAdapter（session の開始・状態・ターン・終了、可用性、receipt） | `api/application/parametric3d-adapter.ts` |
| bundle | `api/domains/capabilities/bundles/parametric3d.bundle.json`（`execution:"session"`、`tools:[]` は ui-compositions と同形） |
| 入力 schema | bundle 内 `schemas[]` の有限 subset で足りるものはそちら。新しい builtin キーが必要なら `api/domains/capabilities/contracts/` に新キー追加（既存キーは変えない） |
| Web adapter | `web/src/domains/parametric3d/toolchain-adapter.tsx`＋登録1行 |
| 3D 表示 | 既定は既存 model3d の three.js 描画機構（[glb-scene.ts](../../web/src/domains/model3d/glb-scene.ts)）を再利用する。Google model-viewer は §7.1 の検討対象で、採用は Phase 2 の比較ゲートで決める。新規 DesignSystem 部品（寸法・検証パネル等）が要る場合は登録手順 §10 E に従い、要否は §8 ゲート後に判断する |

登録は通常の3か所（adapter registry、`hostAdapterDescriptions`、必要なら `domainSchemas`）。新規 DB への別途投入は不要で、起動時の bundle 登録に載せる。

## 5. 専門担当の作業ループ（session の中身）

1. 担当は依頼から形状仕様（必須寸法・任意寸法・単位 mm を正とする）を組み、Forma-Pipe スクリプトを書く。寸法が依頼に無く形状が決まらない場合は、担当が質問する（数値を勝手に決めて完了扱いにしない。ただし置き場所のない小物など、形が本質でない寸法は担当が仮置きし、仮置きした値を報告に明記する）。
2. domain が WASM でスクリプトを実行（eval）し、inspect 結果（外形寸法・体積・面数・多様体判定・名前付き部位の実測）を担当へ返す。実行はチェックポイント単位で、失敗したステップは直前の確定版へ戻す（Forma の tx／rollback 相当を domain の版管理で担保する）。
3. 担当は「指定寸法 vs 実測」の差を見てスクリプトを直し、再実行する。自動修正の往復には上限を設け（回数は実装契約で決める）、上限を超えたら未達の寸法を明示して部分結果として報告する。コード側で形状の意味判断（良い形かどうか）はしない。コードが担うのは数値照合と形式検証だけ。
4. 検証を通ったら担当が確定し、成果物（GLB を正、必要に応じ STL／3MF）を書き出して session を終える。受付と完成を区別し、取消・失効した session の結果は採用しない。

## 6. domain の公開操作とデータ

公開操作（adapter が呼ぶ transaction 操作。名称は実装契約で確定）:

| 操作 | 内容 |
| --- | --- |
| プロジェクト作成・一覧・取得 | タイトル、元の依頼、状態（作業中／確定／失敗） |
| スクリプト版の保存と実行 | 版番号を進めて保存し、WASM 実行と inspect を1回分行う。旧版は残す |
| 検証の記録 | 指定寸法（期待値）と実測、許容差、多様体・体積の結果を版に紐付けて保存 |
| 書き出し | 確定版から GLB／STL／3MF を生成し、成果物ファイルとして保存。形式ごとの制約（STEP はファセットのみ等）を結果に含める |
| 改名・削除 | revision 照合付き。削除は確認を経た操作だけ |

保存するもの: プロジェクト（id、タイトル、依頼文、状態、revision、作成・更新日時）、スクリプト版（本文、パラメータ、検証結果、inspect 概要）、書き出し（形式、版への参照、ファイル参照）。GLB 等のファイルの保存方式（既存 resources の流儀に合わせるか）は実装契約で決める。Forma のスクリプト本文が形状の正本であり、メッシュは再生成可能な派生物として扱う。

成果物は resource kind（例: `parametric3d.model`）を登録し、会話から `a<n>` で Artifact 画面を開けるようにする。Agency の自律実行へは、新規成果物を作る操作だけ `autonomy:"create"` の宣言を検討し、削除・既存変更には付けない。

## 7. 画面（Artifact）

`artifact:parametric3d.workspace@1`（入口は一件）。表示要素: 3D プレビュー（回転・拡大・リセット、既存機構）、寸法と検証結果の一覧（指定値・実測値・合否）、版の一覧、書き出しボタン（GLB／STL／3MF）。画面からの寸法変更は MVP では会話（session 再開）へ寄せ、画面は表示と書き出しに限る。書き出しは `effect:"write"` の登録 action とし、receipt 経由で反映する。

### 7.1 Google model-viewer の検討

[model-viewer](https://modelviewer.dev/)（Google、Apache License 2.0、Web Component `<model-viewer>`。内部は three.js）は、既存ビューアの置換候補ではなく、本担当の詳細表示への追加候補として Phase 2 で比較する。

**既存ビューアが既に担っていること（置換で失うもの）**: 認証付き API から GLB のバイト列を取得して描く（認証情報を含む URL を渡さない）、外部リソースの取得遮断、サムネイル用の静止画 capture、一覧サムネイルの描画キュー、GPU 資源の解放、変化時のみ描画、64 MiB 上限。現行の [Model3dViewer](../../web/src/domains/model3d/Model3dViewer.tsx) と [glb-scene.ts](../../web/src/domains/model3d/glb-scene.ts) が両担当共通の資産であり、model-viewer を入れても three.js 依存は消えない（model-viewer 自身が three.js を含むため、版が二重になる）。

**model-viewer で得られる可能性があるもの**:

| 能力 | 本担当での使い道 |
| --- | --- |
| AR 表示（WebXR／Scene Viewer） | 作った部品・台座を実寸で置いて確認する。机や端末との寸法感の確認は本担当の主眼に合う |
| hotspot／annotation | 寸法・部位名を 3D 上の位置に紐付けて示す。検証結果一覧と 3D 表示を結び付けられる |
| camera-controls・poster・読み込み／失敗の定型表示 | 詳細画面の操作と状態表示を自前実装せずに済む部分がある |

**採用前に潰す制約（Phase 2 の比較ゲート。1つでも不成立なら詳細表示も既存ビューアで作る）**:

| 制約 | 確認すること |
| --- | --- |
| 認証付き取得 | `src` は URL 前提のため、認証付き API で取得したバイト列から作った blob URL だけで動かす。任意 URL・外部 URL を `src` に渡す経路を作らない。GLB 内の外部参照も既存方針どおり遮断できるか |
| 配信方式 | Google の CDN から読み込まない。npm の `@google/model-viewer` を exact pin で self-host し、オフライン・CSP 下で動くこと |
| サムネイル | 一覧サムネイルと capture 相当（静止画化）が既存キューと同じ品質・費用でできるか。できない場合は一覧は既存ビューアのまま、詳細だけ model-viewer という併用に限る |
| 資源管理 | 表示終了時の GPU・メモリ解放、大きな GLB での上限（既存 64 MiB との整合）、繰り返し開閉でリークしないこと |
| バンドル | 既存 three（0.186 系）と model-viewer 内蔵 three の二重同梱で、Web バンドル予算に収まるか |
| AR の実範囲 | iOS Quick Look は USDZ が必要だが Forma の書き出しに USDZ は無い。iOS の AR は対象外と明示できるか（Android／WebXR のみで AR を謳うか、AR 自体を MVP 外にするか） |
| 寸法表示の限界 | model-viewer は測定・断面・ワイヤーフレーム・部位選択を持たない。寸法の数値検証は domain の inspect が正であり、hotspot は表示補助に留める（ビューア側で測った値を検証結果にしない） |

判断の既定値は「既存ビューアで MVP を作り、model-viewer は詳細表示の AR と寸法 hotspot が上記のゲートを通った場合だけ採用する」。採用する場合も、一覧サムネイル・検証の数値・書き出し判定は既存機構と domain に残し、model-viewer を表示層の一部に限定する。

## 8. 実装前の調査ゲート（Phase 0、実施済み 2026-12-06）

実測結果（`/tmp` の隔離環境で `forma-3d@0.4.5` を使い、Bun から実行）:

| 確認項目 | 結果 |
| --- | --- |
| API | WASM 版に `FormaSession`（eval／inspect／tx／exportBytes）が揃い Bun で動作した。CLI は `eval --strict --scene --json --out <file> --render <png> -` で標準入力のスクリプトから JSON 観測（parts ごとの size・volume・watertight 等）と GLB／PNG を返した（終了コード 0。strict 失敗は 3） |
| ライセンス | **GPL-3.0-or-later で確定**（package.json 実物）。本体 MIT への WASM 組込みは取りやめ、利用者の判断で CLI サブプロセス方式へ変更した（§2）。配布物に GPL の Forma CLI を含める場合の義務は、公開配布の判断時に別途確認する |
| バージョン固定 | `forma-3d` を exact pin（`0.4.5`）で依存に入れる。更新時は Phase 0 のプローブ（台座形状の eval／inspect／書き出し／決定性）を再実行する |
| kernel の限界 | 直径80mm・高さ5mmの円柱台座＋溝で実測 `size [80,80,5]`、watertight、体積も取得できた。多面体近似（円は `segs` の多角形）であることは検証結果の表示で前提とする |
| 決定性 | 同じスクリプトの再実行で size・volume が完全一致した。寸法照合は厳密一致を基本にできる |

## 9. 段階計画

| 段階 | 内容 | 完了の証拠 |
| --- | --- | --- |
| Phase 0 | §8 の調査（WASM を実際に読み込み、サンプル形状を eval／inspect／書き出し） | 本書への調査結果の追記と、接続方式の再確認 |
| Phase 1 | domain＋adapter＋bundle（session）。Forma はスタブ差し替え可能な port の後ろに置く | `bun run toolchain:bundle -- check`、adapter の固定試験（正常・拒否・replay・revision 競争）、`bun run verify -- --domain parametric3d`（影響する利用側も） |
| Phase 2 | Artifact 画面＋Web adapter＋resource 登録。model-viewer は §7.1 の比較ゲートを通った場合だけ詳細表示へ採用する | Web adapter 試験、ブラウザ試験（入口一件、表示、書き出し、競合時の読み直し）。model-viewer 採用時は blob URL のみ・CDN 不使用・解放とバンドル予算の確認を加える |
| Phase 3 | 自然言語受入 | 凍結ケース（§10）で実 LLM・実 Forma の受入結果を固定試験と分けて記録 |

サーバーの起動・再起動は行わない。開発反映は `bun run dev:apply` を使い、できない場合は理由を報告する。

## 10. 受入ケース（凍結候補）

1. スマートフォン台座: 「直径80mmの円形台座に、4本の支柱とスマートフォンを固定する溝を作って」。溝幅・深さが未指定なら担当が質問するか仮置きを明示し、台座直径80mm は実測で一致すること。多様体であること。
2. 寸法変更: 「台座を直径90mmに」で新版ができ、実測90mm、旧版が残ること。
3. 書き出し: 同じ版から GLB と STL を出し、再読み込みで寸法が一致すること。STL に色・素材情報が無いことが結果に書かれること。
4. 失敗の自動修正: わざと重なる支柱などを指示し、担当が inspect の失敗を見て直すか、直せなければ未達を明示して終えること（黙って成功扱いにしない）。
5. 対象外の依頼: 「歩くキャラクターを作って」は本担当の対象外として、既存 model3d 等への案内になること。

## 11. 実装結果（2026-12-06）

実装済み（MVP）:

- domain `api/domains/parametric3d/`（プロジェクト・work・receipt・revision の migration、Forma CLI port、session の作業文書、保存／削除／名前変更、studio source、resource adapter `parametric3d.model`、書き出し HTTP `GET /api/parametric3d/{projects|works}/:id/content?format=`）。
- adapter `api/application/media/parametric3d-adapter.ts`（session lifecycle＋文書 check／commit。check が Forma CLI を実行し、実測ブロック `# [inspect]` を文書末尾へ生成する）と bundle `parametric3d.bundle.json`（`parametric3d_studio`、session 型）。
- 画面 `artifact:parametric3d.workspace@1`（DesignSystem `Parametric3dWorkspace`、artifact-ui view `parametric3d-workspace`、Web adapter、既存 three.js シーンの共有配置 `web/src/components/domains/glb-scene.ts` での表示、形式別ダウンロード）。
- 登録: migrations、server-wiring、toolchain／toolchain-host、resources wiring、app-modules（HTTP）、scripts/domains.ts、resource kind `parametric3d.model`、bundle check 用 BACKENDS。依存に `forma-3d@0.4.5` を exact pin で追加し、`bunfig.toml` の `minimumReleaseAgeExcludes` へ利用者明示選択として追加した。

確認済み: bundle `check` 通過、`bun run verify -- --domain parametric3d` 通過、ドメイン試験（実 Forma CLI で直径80mm台座の実測 `[80,80,5]`・GLB／PNG 書き出しを含む）と adapter 試験、DesignSystem 部品試験、型検査（`bun check`）通過。

独立レビュー（2026-12-06、correctness/security）と一括修正: inspect ブロックへの改行流入の遮断、rename が編集中 work の保存を壊す問題の修正、scope 照合の追加、`requireUi` を replay より先へ、Forma CLI の PATH 探索を廃止（pinned package のみ）、書き出しファイルの事前サイズ判定と結果キャッシュ（評価・書き出し、4MiB 以下・32件まで）、Web の GLB 読みをストリーミング化、未処理だった「会話に戻る」操作を実装。残る既知の制約: Forma の評価は session 文書 check の契約上、同期サブプロセスで writer transaction 内に実行される（実測は1回あたり約0.1秒。結果キャッシュで再評価は避ける）。check を transaction 外へ出す host 側の分離は未実施で、次期の host 改修候補。

画面の作り直し（2026-12-07、利用者の指示「本格的な3Dモデリングをプレビューできる画面」「過去の制作物一覧は既存のgrid UIを使う」）:

- 3D表示を model3d と共用の `glb-scene` から、本担当専用の CAD 風ビューア `web/src/domains/parametric3d/cad-scene.ts`（補助線は `cad-guides.ts`）へ替えた。GLB の取得経路（認証付き API・64 MiB 上限・外部取得の遮断）と GPU 資源の解放（`disposeObject`）は従来どおり。部品ごとの色分け、稜線・陰影・ワイヤー・透過、視点6方向、平行投影、外形の寸法線、mm 方眼、Z-up の座標軸、高さ方向の断面、クリックでの部品選択を持つ。下書きの版が変わるたびに読み直す（従来は workRef が同じだと再描画されなかった）。
- 画面は「モデル」「ライブラリ」のタブ構成。ライブラリは DesignSystem の `ImageGrid` で、サムネイルは Forma の等角1面 PNG（書き出し HTTP に `view=iso` を追加、既定は従来の四面図 `quad`）。保存したモデルを開くと、下書きと別のモデルであれば下書きより優先して表示し、「作業中の下書きを表示」で戻れる。
- 実測の表示を拡張した（外形は全部品の実測範囲から計算、部品ごとの範囲・表面積・個数、警告、Formaスクリプトの読み取り表示）。値はすべて既存の inspect 結果で、新しい測定は加えていない。

未実施・残件:

- 実 LLM の自然言語受入（§10 の凍結ケース、スマホ台座の会話3往復）。
- ~~画面の work 表示は platform の既存方式（ui-compositions と同じく scope 内の最新 work）に従う。複数会話で同時に session を開く使い方では下書きが混線し得るため、session 紐付けは将来課題。~~ 解消済み（2026-12-09、[専用エージェントの記憶の共有と3D担当](../dedicated-agents-shared-memory-and-3d-agent-2026-12-09.md) §5.3）: 画面の下書きは会話ごとの live な session の work に結び付く。
- Google model-viewer（§7.1）は未採用のまま。比較ゲートは Phase 2 以降。
- `bun run verify -- --domain capabilities` と model3d の Web 試験に、本作業と無関係の既存失敗が残る（作業ツリー内の他作業起因。capability seed の kakudo 参照と `model3d-artifact.test.tsx` の読込待ちで、本実装の退避実験でも再現した）。

## 12. 未決事項（残件）

- スクリプトと成果物ファイルの保存方式、容量上限、保持期間
- 自動修正の往復上限と、session の時間制限（`timeLimits` を bundle に書くか）
- 寸法の許容差の既定（例: 印刷用途と表示用途で分けるか）
- DesignSystem の新規部品（寸法・検証パネル）が要るか、既存部品の組合せで足りるか
- model-viewer を採用するか（§7.1 のゲート結果による）。採用時の AR の対象範囲（iOS を外すか、AR 自体を MVP 外にするか）
- Forma の更新を追う頻度と、更新時の再検証範囲（§8 の固定方式と連動）

# 複数セッションでの進め方

[全体計画](README.md) ／ [公開契約](contracts.md) ／ [受入と復帰](release.md)

各セッションは一つの担当記号で開始する。記号と作業票番号の組で成果を識別する。たとえば `ME1` は Memory の作業票1。セッション間の引き渡しはファイルで行い、別のチャットへの送信は行わない。開発元と Eumenes の双方に作業がある場合も、各リポジトリを開いたセッションはそのリポジトリだけを編集する。配布元と受入側の成果にそれぞれ `提供` と `利用` の別を付ける。

## 最初に開くセッション

4枠は配置例。H が共有変更を受け持ち、残りは完了した枠から次の作業へ進む。引き渡しを待つ間は、別の票の独立試験を進めてよい。リポジトリをまたぐ場合は、受け手側で新しい作業単位として開始する。

| 枠 | 最初の担当と作業ディレクトリ | 先に得る結果 | 次の候補 |
| --- | --- | --- | --- |
| 1 | [H](eumenes.md)　`eumenes` | 基準版・既存差分・共有ファイルの担当・試験対象を固定 | 受入を随時実施。余力で WF、ST |
| 2 | [IF](inference.md)　`eumenes` | 3利用先の現行動作と推論の最小契約 | VO → AU、BR |
| 3 | [ME](memory.md)　`eumenes_memory` | 記憶フィルター適用後の検索比較。製品を編集しない | WO → SK、CU |
| 4 | [CX](context.md)　`eumenes` で比較例を準備 | 予算計算の公開契約と固定例。独立先の作成は合意後 | DL → AG、TP → PL、AR |

2枠なら H が IF の初回も持ち、もう1枠で ME → CX を進める。追加枠では AG の配布差分調査、WO の現行照会、PL の計画検証、AU の信号処理試験、AR の状態遷移試験を同時に開始できる。契約の承認前は比較対象と入出力例の整理まで。実装に進む段階では [担当別計画](README.md) の対象と依存を確認する。

### 4枠が同時に始まる場合

1. H が Eumenes の `spec/verification/sdk-refactoring/H/H0-<版>.md` に開始時点の対象と差分、各担当の記録先を記す。IF・ME・CX は同時に現行実装の読取りと合成入力の準備を始められる。
2. IF は H0 と手元の対象が一致したら IF1 の現行結果を保存し、IF2 に進む。CX は見積りと切断の例を CX 専用の記録に置く。ME は開発元の記録に参照した Eumenes の版と対象ファイルの hash を添える。
3. H は IF2 の記録から必要な接続変更を引き取り、H1 の結果を残す。ME1 と CX1 は先に届いたものから受け取り、各記録へのリンクを添える。片方が未着でも推論の合否を決められる。
4. 基準が途中で変わったら、影響した入力と所有者を特定する。例として `context-budget.ts` の変更は CX の比較を取り直し、IF の3利用先に波及する場合だけ IF も再試験する。前の版の結果は残す。

### 最初の4枠への依頼文

以下は[最初の合意単位](README.md#最初の合意単位)を承認した後に使える。各枠の依頼はそれぞれの作業ディレクトリを起点にしている。

**1　Eumenes の統合担当**

> `spec/sdk-refactoring-2026-12-13/` の sessions.md、contracts.md、eumenes.md、release.md を読み、H0 と H1 を担当してください。初めに基準版、他作業の差分、担当別の検証先を記録してください。IF の引き渡し後に3利用先の接続と失効を確認し、ME1・CX1 は比較例を受領してください。依存更新と実環境への反映はまだ行いません。

**2　Eumenes の推論担当**

> `spec/sdk-refactoring-2026-12-13/` の sessions.md、contracts.md、inference.md を読み、IF1 と IF2 を担当してください。画像・音楽・Excalidraw の現在の試験結果を固定し、計画用の3操作に依存を絞ってください。組立ての変更は H に引き渡し、IF3 の音声や会話の変更には進みません。

**3　Memory の提供担当**

> `../eumenes/spec/sdk-refactoring-2026-12-13/` の sessions.md、contracts.md、memory.md と自分のリポジトリの導入手順を読み、ME1 の比較例を担当してください。現行の検索と公開操作の違い、順位・版・印を保持する合成例、ME2 の公開型案を渡してください。Eumenes は参照だけとし、配布物を更新しません。

**4　Eumenes の文脈担当**

> `spec/sdk-refactoring-2026-12-13/` の sessions.md、contracts.md、context.md を読み、CX1 を担当してください。現行関数から予算、境界値、切り詰め、会話単位の合成例と期待結果を取り、独立版の公開型案を渡してください。inference と dialogue の既存試験は読み取りに限り、リポジトリ新設と配布は行いません。

## 編集の割当

`E/` は Eumenes のルート。表内の `domains/` は `E/api/domains/`、`application/` は `E/api/application/` を指す。「所有」はこの計画で変更する部分の編集担当を示す。ディレクトリ全域の改修許可を意味しない。例外を先に適用する。

| 担当 | 配布元・検討先 | Eumenes で編集する範囲 |
| --- | --- | --- |
| H | 受入専任 | `E/vendor/`、`package.json`、`bun.lock`、`scripts/`、`docs/domains.md`、`application/server*.ts`、`app*.ts`、`migrations*.ts`、`vendor.test.ts`、共通組立て、`domains/{queue,resources}/`、横断試験と最終記録 |
| IF | 本体内 | `domains/{inference,image,music,excalidraw,ocr}/` の推論契約・利用試験。後続の残存利用は下記引渡し方式 |
| DL | 本体内 | `domains/dialogue/` のうち CU 既存担当の作業中ファイルを除く。専門担当・記憶・文脈・Steer・Agency が必要とする変更も DL に集約 |
| VO | 本体内 | `domains/{voice-dialogue,live-voice}/`、`application/media/live-*.ts`、`web/src/domains/{voice-dialogue,live-voice}/`、音声の workspace・client・ブラウザー試験 |
| CX | `eumenes_context`（新規案） | `api/infrastructure/context-budget.ts` と専用試験。inference の再公開は IF、メッセージ構築は DL |
| ME | `eumenes_memory`（host 含む） | `domains/{memory,steward}/`、`application/memory-*.ts`、`application/memory-package-integration.test.ts` |
| AG | `eumenes_agency` | `application/agency/` のうち TP・ST・CU の明記分を除く。目標の採用と既存の統合試験も AG |
| WO | `eumenes_world_model` | `domains/world/`、`application/world/`。Steward は ME、報告採用は AR、会話の読取りは DL |
| PL | `eumenes_pipeline` | `domains/pipelines/`、`application/pipelines/`、`domains/agent-runtime/service/{execution-pipeline,execution-compose}.ts` と `domains/agent-runtime/test/pipeline-execution.test.ts` |
| TP | `eumenes_thought_plan` | `application/agency/goal-thought-port.ts` とその専用試験。`goal-deliberation.ts` と `goal-advance-handler.ts` は AG |
| SK | `eumenes_skill_smith` | `application/knowledge/`、`application/work/supervision-research-skill*.ts` |
| BR | `eumenes_interact` | `domains/browser/`、`application/browser/`、`tests/browser/browser-interact.spec.ts` |
| ST | `eumenes_steer` | `application/agency/agenda-steer.ts` とその専用試験。`always-on.test.ts` は AG |
| CU | `eumenes_curiosity` | 既存 CU 票の `application/agency/curiosity-*.ts` と `domains/dialogue/test/curiosity-receipts.fixture.ts` は既存担当が優先。既存の Agency への差分は AG、依存は H に引き渡す |
| AU | `web/src/domains/audio/` 内から開始 | 同ディレクトリの実装・試験。`tests/browser/voice-*.spec.ts` は VO に依頼 |
| AR | `domains/agent-runtime/` 内から開始 | 同ディレクトリの PL 担当分を除く。`domains/tool-runtime/` への依頼は H が調整 |
| WF | `llm-fetch` は初回参照のみ | `domains/web-research/` の取得互換試験。製品での検索先変更は対象外 |

未割当・複数領域のファイルは先に H が担当を一人に決め、該当票の引渡し記録へ追記する。たとえば IF が新しい呼出し型を決めても、`voice-dialogue` は VO が書き換える。依頼側は必要な型と合成例を渡す。既存のツールチェーン、生成カタログ、DB migration の変更は初回予定に含めない。

## 作業の順序と待ち合わせ

| 合流点 | 並行できる作業 | 合流に必要なもの | 次へ進めない場合 |
| --- | --- | --- | --- |
| 基準 | H0 と各担当の現行動作確認 | 基準 commit、対象差分、既知失敗、対象外の作業、各担当の出力先 | 未確定ファイルだけを保留。独立した固定例を作る |
| 最初の実証 | IF1・IF2、ME1、CX1、AG1、その他の単体比較 | H が IF の3利用先と失効試験を確認。変更前の値と判断順を保持 | 型だけ変えて失効条件がずれた場合は IF に戻す |
| 配布 | 各提供側が独立に梱包。更新不要な担当は比較結果だけ提出 | H が同じ基準に対して候補を一つずつ検査。互いに必要な依存は組で検査 | 未受入の依存は旧版のまま。製品に仮の成功実装を足さない |
| 接続 | IF の公開型確定後に VO・AR・DL。CX と ME は個別に DL と結合。PL と AR は別ファイルで進める | 各単独差分の受入後、DL は CX＋ME、VO は IF＋AU、AG は TP＋ST、AR は PL と結合 | 先に通った単独試験と統合結果を分ける。未着の相手は既存版の試験に限る |
| 本体採用 | H が整合した候補を組み立てる。各担当は差分レビュー | 対象単位で[移管元の撤去条件](eumenes.md)と[通し試験](release.md)を満たす | 影響範囲だけ旧版で維持。未達を明記し、他の独立した移行を進める |

AG の現行動作の移植と Agenda の新しい採用方式、WO の既存照会と PW5、CU の合成試験と実運用は別々に判定する。後者を前者の前提にしない。

## 同じ main で作業する手順

1. 開始時に `git status --short --branch` と対象の差分を確認する。他の作業の変更を戻さない。共有ファイルの変更が重なる場合はそのファイルだけを引き渡す。ブランチや別チャットを作らない。
2. 各担当は自分の固定例と専用試験を担当領域内に置く。並行検証は[固定コピーの手順](../../docs/verification.md#並行作業中の固定コピー)で分離する。実行中の checkout で依存更新・生成・共通の出力先への上書きを競合させない。
3. Eumenes 側の担当は `spec/verification/sdk-refactoring/<担当>/<票>-<版>.md` に記録する。提供側は自分のリポジトリの既存の検証先を使う。記録は実施時に作成し、同名ファイルは上書きしない。H だけが Eumenes の総合判定を更新する。
4. 提供側のソース差分を Eumenes に取り込まない。H は引き渡された配布物と公開型で照合する。本体側の依存更新、生成、共有配線は受け付けた順に一件ずつ確定する。基準が変わったら該当する利用側だけ再検証する。

### セッションの開始文

```text
担当は <記号>、対象は <リポジトリ>、今回は <票・提供または利用>。
Eumenes の spec/sdk-refactoring-2026-12-13/README.md、sessions.md、
contracts.md、担当計画、対象リポジトリの作業規則を確認する。
合意された票だけを進め、初めに基準版・既存差分・編集範囲を明示する。
共有変更は引き渡しに記載する。未合意の仕様変更、他チャットへの送信、
サーバーの直接操作は行わない。部分・結合・通しの結果を区別して残す。
```

### 引き渡しの書式

```text
担当・票・提供／利用・対象版・状態（準備中／提供済／結合済／撤去可／保留）
基準 commit と対象差分の SHA-256、編集したパス、他作業との重なり
公開名・型・互換性、合成入力と期待値、旧実装との比較結果
配布物の場所・版・SHA-256・依存条件、または更新不要の根拠
実行コマンド・試験対象・結果・未実施理由、入力の前後 hash
受け手、必要な共有変更、撤去できる記号、戻す版と手順、未解決事項
```

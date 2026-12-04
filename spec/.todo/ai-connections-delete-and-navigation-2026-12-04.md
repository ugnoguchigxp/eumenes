# 「AIと接続」の削除を即時保存にし、区分の並びを縦の一覧にする

2026-12-04・第1稿・利用者の指示で実装（「すぐに実装に移りなさい」）・固定試験済み。

## 1. 背景

| 起きたこと | 原因 |
| --- | --- |
| 接続一覧の「削除」で確認ダイアログの「削除」を押しても、何も消えない | 行の削除は `effect: "draft"`（共有下書きへの追加）で、「設定の変更をすべて保存」を押すまで送信しない。ダイアログが閉じても、消えていないことが画面からわからない |
| 保存済みの API キーだけを消す方法が見つからない | 「キーを削除」は「利用するAI」の接続ごとの欄にあるスイッチで、これも下書きに入るだけ |
| 「利用するAI」の区分タブが読めない（利用者のスクリーンショット） | LARM・利用先3つ・接続5件・モデル約10件の区分が、1行の横スクロールのタブに並ぶ。名前が途中で切れ、モデルの区分は接続名だけが見えるため同じ名前が並び、どれを開いているかもわかりにくい |

## 2. 変えること

### 2.1 削除はすぐに保存する

| 操作 | 場所 | 確認ダイアログの文言 | 押したあと |
| --- | --- | --- | --- |
| 接続の削除 | 「登録した接続」→「クラウド接続」の行の「削除」 | この接続と、登録済みのモデルを削除します。割当は解除されます。すぐに保存されます。 | すぐ保存し、一覧から消える。完了文「接続を削除しました」 |
| モデルの削除 | 「登録した接続」→「モデル」の行の「削除」 | このモデルを削除します。代替先だった用途は解除されます。すぐに保存されます。 | すぐ保存し、一覧から消える。完了文「モデルを削除しました」 |
| 保存済みキーの削除（新設） | 「クラウド接続」の行の「キーを削除」 | 保存済みのAPIキーを削除します。すぐに保存されます。接続先に対応する環境変数（`OPENAI_API_KEY` など）があれば、以後はそちらを使います。 | すぐ保存する。認証の欄が「環境変数」か「なし」に変わる。完了文「保存済みのキーを削除しました」 |

- 削除は共有下書きを経由しない。下書きに別の変更があっても削除はできる。削除はそのとき保存済みの設定に対して行い、下書きの変更は送らない。
- 削除に成功したら、下書きのうち削除した接続・モデルを対象にした変更を取り除く（対象のない変更を残さない）。
- 「キーを削除」は認証が「保存済み」の行だけに出す。保存行があれば復号できなくても削除できる。環境変数の既定は `https` の接続だけに使う。
- 「利用するAI」の接続欄にある「キーを削除」スイッチは廃止する。これを使う項目はほかにないので、スイッチの仕組み（`DELETE_SUFFIX` と、`unset` を持つ秘密項目の扱い）も削除する。キーの入力欄（「APIキー／setup-tokenの更新」）は今のまま残す。

#### 送信の構成

| 行の操作 | binding | adapter の operation | 入力 | 保存 |
| --- | --- | --- | --- | --- |
| 接続の削除 | `delete-connection`（`effect: "write"`） | `settings.delete-connection` | `{ "connectionId": "<uuid>" }` | 既存の `structure:settings.delete-connection@1` を、保存済み文書と現在の revision に適用して1回で保存 |
| モデルの削除 | `delete-resource`（`effect: "write"`） | `settings.delete-resource` | `{ "resourceId": "<uuid>" }` | 既存の `structure:settings.delete-resource@1` を同様に適用 |
| キーの削除 | `delete-key`（`effect: "write"`、新設） | `settings.delete-key` | `{ "connectionId": "<uuid>" }` | `keys: [{ connectionId, value: null }]` で保存（settings domain の既存の削除経路） |

- 3つとも `origin.kind === "ui"` のときだけ受け付ける（既存の `settings.apply` と同じ）。受領記録（receipt）には id と revision だけを残し、値は残さない。
- 画面定義（`settings.ai-connections`）は revision 10・11 を足す（11 は「キーを削除」を保存済みキーのある行だけに出す `when` を追加）。適用済みの revision 6〜9 はそのまま残す。bundle の artifact 上限を 16 から 24 に上げる。

### 2.2 区分を縦の一覧にする

区分の多い設定画面では、区分を左の縦一覧で選ぶ。名前は折り返して全文を出し、種類と状態を2行目に出す。

```
┌ 利用先 ───────────────┐  ┌──────────────────────────────┐
│ LARM接続               │  │ 用途        [ 聞き取り      ▾ ] │
│ 会話の利用先           │  │ モデル名    [ gpt-transcribe   ] │
│ 聞き取りの利用先       │  │ ...                              │
│ 読み上げの利用先       │  └──────────────────────────────┘
├ 接続とモデル ─────────┤
│ openai apis            │
│  OpenAI互換API・環境変数│
│   gpt-4.1              │
│    会話・未割当         │
│ ▶ gpt-transcribe       │
│    聞き取り・割当済み   │
│ worker ai              │
│  Cloudflare Workers AI・保存済み │
│   @cf/openai/whisper   │
│    聞き取り・未割当     │
│ ...                    │
└───────────────────────┘
```

| 区分 | 1行目 | 2行目 | 字下げ |
| --- | --- | --- | --- |
| LARM・利用先 | 今の名前（「LARM接続」「会話の利用先」など） | なし | なし |
| 接続 | 接続名 | 種類・認証（例「OpenAI互換API・環境変数」） | なし |
| モデル | モデル名 | 用途・割当（例「聞き取り・割当済み」） | 1段（その接続の下に並べる） |

- 開いている区分は背景色と左の線で示す。
- 幅の狭い画面（720px 未満）では、縦一覧の代わりに見出し付きの選択欄（`<select>` と `<optgroup>`）を出す。
- design-system の `SettingsFieldGroup` に `category`（見出し）・`meta`（2行目）・`depth`（字下げ）を足す。どれかの区分が `category` を持つときだけ縦一覧にし、ほかの設定画面（表示・音声など）は今のタブのまま。

### 2.3 認証の表示

「クラウド接続」の認証の欄と、上の2行目に出す認証の値を次のとおりにする。

| 状態 | 表示 |
| --- | --- |
| 保存済みのキーがある | 保存済み |
| `envRef` を指定している | 環境変数 |
| キーも `envRef` もなく、接続先に対応する環境変数がある（2026-12-04 に追加した既定） | 環境変数 |
| Codex SDK のログイン | ログイン |
| どれもない | なし |

判定は settings domain の診断（`credentialAvailable`・`source`）を使う。

## 3. 変更するファイル

| 範囲 | ファイル |
| --- | --- |
| adapter の削除3操作 | `api/application/settings/settings-adapter.ts`（と試験） |
| 認証の表示 | `api/application/settings/settings-structures.ts` の `connectionTargets` |
| 画面定義 | `api/domains/capabilities/bundles/settings.bundle.json`（`settings.ai-connections` revision 10、binding の変更と `delete-key` の追加、確認文言） |
| 下書きの後片付け・スイッチの廃止 | `web/src/domains/toolchain-artifacts/draft-actions.ts`・`drafts.ts`・`input-bridge.ts`、`web/src/domains/settings-data/settings-screens.ts` |
| 縦一覧 | `packages/design-system/src/components/SettingsPanels/index.tsx`・`style.css`、`packages/artifact-ui/src/settings-contracts.ts` |
| 区分の見出し・2行目 | `web/src/domains/settings-data/settings-screens.ts` の `buildInputs`・`groupsFor` |
| 文書 | `docs/settings.md` |

## 4. 試験

| 試験 | 確かめること |
| --- | --- |
| adapter（bun） | 3操作が1回で保存されること。下書きを経由しないこと。保存済みキーがないときに `no_stored_key` で拒否すること。`ui` 以外からの呼び出しを拒否すること |
| Web（vitest） | 確認後に1回だけ送信し、一覧から消えること。下書きにある、削除対象への変更が消えること。下書きの別の変更は残ること |
| design-system | `category` があるとき縦一覧で、ないときタブのまま。狭い幅では選択欄になること |
| 検証 | `bun run verify -- --domain settings`、影響のある `capabilities` と `inference` |

## 5. 範囲外

- 削除の取り消し（元に戻す）。
- 接続・モデルの編集欄を「登録した接続」タブへ移すこと（区分の並びの改善だけを行う）。

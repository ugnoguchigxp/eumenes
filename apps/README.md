# Eumenes 上で動くアプリ

Eumenes 本体の上で動くアプリ（toolchain＋画面）を、本体とは別にここへ置く。1アプリ1ディレクトリ。設計は [アプリの分離](../spec/apps-separation-2026-12-06.md)。

| アプリ | 内容 | 文書 |
| --- | --- | --- |
| `othello` | オセロ | [docs/othello.md](../docs/othello.md) |
| `chess` | チェス | [docs/chess.md](../docs/chess.md) |
| `drop-duel` | ぷにぷにドロップ | [docs/drop-duel.md](../docs/drop-duel.md) |
| `web-blender` | 会話と共有する 3D 編集 | [docs/web-blender.md](../docs/web-blender.md) |

## 1アプリの中身

| 場所 | 内容 |
| --- | --- |
| `<app>/domain/` | 業務判断・SQL・試験（contracts・repository・service・test・index） |
| `<app>/application/` | `DomainAdapter`、queue の仕事、HTTP 結合試験 |
| `<app>/contexts/` | SystemContext（`*.context.toml`。`apps/s11tnext.config.toml` で別 catalog に組む。key は `<app>.contexts.<name>`） |
| `<app>/<app>.bundle.json` | toolchain・binding・artifact・schema の bundle（`capabilities` の種まきが読む） |
| `<app>/components/` | 画面部品（`@eumenes/design-system` の公開口だけを使う） |
| `<app>/web/view.tsx` | OpenUI view（`@eumenes/artifact-ui` の `useAction` を使う） |
| `<app>/web/toolchain-adapter.ts` | Web adapter。`<app>/web/query.ts` に自分の query root |

## 本体との継ぎ目

本体が import するのは次の登録口だけ。アプリを足すときは、ここに1行ずつ足す。

| 登録口 | 足すもの |
| --- | --- |
| `server.ts` | migration、backend 名、adapter の説明と生成、記憶に残す結果の出所（`appObservedSources`） |
| `schemas.ts` | 道具の入力 schema（`builtin:<key>` として本体の固定一覧に入る。保存済みの道具の版が key を持つので変えない） |
| `views.ts` | view の名前・表示名・読み込み、画面のデータ型、画面の操作名 |
| `web.ts` | Web adapter の読み込み、会話の変更で読み直す query root |

`bun scripts/boundaries.ts` が次の線を検査する。

| 規則 | 内容 |
| --- | --- |
| 登録口の利用者 | `server.ts` は `api/application`・`scripts`、`schemas.ts` は `api/domains/capabilities/contracts`、`views.ts` は `packages/artifact-ui/src`、`web.ts` は `web/src` だけが import する |
| アプリ同士 | import しない |
| アプリの中 | `domain` → `domain`。`application` → `application`・`domain`・`contracts.ts`・`system-context.ts`。`web` → `web`・`components`。`components` → `components`・`component-test-env.ts` |
| 部品と本体 | `components` は本体を相対パスで読まない（`@eumenes/design-system` などの package の公開口から使う） |

## 検証

```sh
bun run verify -- --domain <app>
bun test ./apps/<app>
bunx vitest run apps/<app>
```

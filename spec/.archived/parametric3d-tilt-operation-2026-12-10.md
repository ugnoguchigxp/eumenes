# 3Dモデリング担当の「部品を倒す」操作

2026-12-10・設計。同日実装・固定試験済み（実 Forma CLI 0.4.5 を含む）。実会話は未確認。利用者の決定「回転の符号を担当に選ばせず、倒す操作を足す」を受けた設計。
経緯は [専門担当の残りの課題の扱い](../specialist-remaining-issues-2026-12-10.md) §8.1 の「未解決」。

## 1. 目的と対象外

| 区分 | 内容 |
| --- | --- |
| 目的 | すでにある部品を倒す・起こす・傾ける変更で、回転の符号と軸の位置を host が決める。担当は「どの部品を・上面をどの向きへ・何度・どこを動かさずに」だけを渡す |
| 目的 | 倒す前後の上端・下端の位置を Forma の実測で返し、返答の向きと移動量をその値に基づかせる |
| 対象外 | Forma（`forma-3d` 0.4.5、GPL-3.0-or-later、別プロセスの CLI）への変更・import。操作はすべて parametric3d domain の側に置く |
| 対象外 | doc.edit／doc.write の中の rot を host が拒む・書き換える処理。発話の語句での振り分け。プロンプトへの例の追加 |
| 対象外 | 実測ブロック（`# [inspect]` の行）の書式変更、画面（Artifact・Web）の変更、DB の migration |
| 対象外 | z 軸まわりの回転（向きを変える）、斜め方向（x と y の合成）へ倒すこと。前者は従来どおり担当が rot を書く |

## 2. 事実（実 Forma CLI 0.4.5 で確かめた。再計測は不要）

| 事実 | 確かめた内容 |
| --- | --- |
| 再代入ができる | `back = back \| move(...) \| rot(...) \| move(...)` をスクリプトの末尾に足すと、その部品だけが変わる。行末の `# ...` コメントも通る |
| 符号 | rx が負のとき上面は +y へ、正のとき −y へ。ry が正のとき +x へ、負のとき −x へ |
| `\|` の後の rot は原点まわり | `move(−軸) \| rot \| move(+軸)` で任意の軸まわりになる |
| `section(part, z)` は断面の範囲を返す | `query: section(back, z=869.550): loops=1 area=8000.0000 perim=840.0000 xy=[-200.000,170.000]..[200.000,190.000] size=[400.000,20.000]`。高さが外れると `loops=0` |
| 照会は書いた順に評価される | 再代入より前の `section()`・`clearance()` は倒す前の形を測る |
| 目印の部品が測れる | `eumenes_tilt_top = box(1, 1, 1, at=(0, 180, 870)) \| move(...) \| rot(...) \| move(...)` の範囲の中心が、元の点の移った先になる（JSON の `bbox_min`・`bbox_max`） |
| 倒す側の下の縁を軸にすると沈まない | 座面の上に載った背もたれ（座面の範囲内）で、最下点の高さが変わらず `contact: back<->seat kind=FlushContact` が残る。中心や反対側の縁を軸にすると `Intersecting` になる |
| 端の断面の中心は「後」の報告に使えない | 倒した後の最も高い断面は角の細い帯で、厚い部品を小さく倒すと中心が逆向きに動いて見える。幅の広い板では上がった側の端になる。前の点が移った先（目印）で報告する |
| 既存の port で足りる | `FormaExecutor.eval` の `inspect.parts[].bboxMin/bboxMax` と `inspect.queries[]`（`query:` を除いた行）だけで実装できる。port は変えない |
| 文書の検査は transaction の中で CLI を動かしている | `specialist-agent.ts` の `document.check(text)`（`Bun.spawnSync`）。同じ扱いで、倒す操作も `invokeInTransaction` の中で CLI を3回動かす（1回 数ms＋起動） |
| 担当の道具の結果 | `specialist-port.ts` は adapter の結果から `answerContext` と `specialistHandoff` だけを担当へ返す。`answerContext.revision` が数値なら host が版を記録する（`specialist-invoke.ts`）。拒否は `Error.message`（`/^[a-z_]+$/`）が code、`error.detail`（文字列、1000字まで）が直しの手掛かりになる |
| 受領の表は使えない | `parametric3d_receipts` は `projectId` が必須。未保存の下書きには project が無い |

## 3. 決めたこと

| 事柄 | 決定 |
| --- | --- |
| 操作の形 | 担当の道具 `parametric3d.tilt-part`（操作 `parametric3d.tilt`）。host がスクリプトの**末尾に1行足す**。既存の行は読まず、書き換えない |
| 部品の指定 | 下書きの最新の実測（`inspect_json`）にある部品名と完全一致。無ければ `part_not_found`（detail に部品名の一覧） |
| 向きの指定 | `topToward`: `+x`・`-x`・`+y`・`-y`。「部品の上面の中心が動く水平の向き」。その向きの側が下がり、反対側が上がる。高い部品でも平たい部品でも同じ規則 |
| 角度 | `degrees`: 今の姿勢から追加する角度（0 より大きく 90 以下）。絶対角は扱わない。戻すときは逆向きに同じ角度 |
| 動かさない所 | `keep`: `bottom`（最下点の高さと、倒す側の下の縁）・`top`（最上点の高さと、反対側の上の縁）・`center`（部品の範囲の中心）。必須（既定値を持たない） |
| 軸の求め方 | 倒す前の上端・下端の断面（`section`）の範囲から host が計算する。すでに傾いた部品でも実際の縁に近い位置になる |
| 高さの合わせ | `bottom`・`top` では、回転だけの形を一度測り、最下点（最上点）が元の高さに戻る量を最後の `move` の z に足す。Forma の `align` は使わない（足す行を move・rot だけにして、目印と同じ変換にするため） |
| 報告 | 倒す前の上端・下端の点（端から少し内側の断面の中心）と、その点が移った先（目印の実測）。上端の移動量も返す |
| 向きの確かめ | 目印の実測で、上端が下端に対して頼まれた向きへ動いたことを host が確かめてから版を作る。違えば `tilt_direction_unverified` で何も保存しない |
| 履歴 | 足した行の末尾に `# [tilt] topToward=+y degrees=10 keep=bottom` を付ける。担当はこれを倒した履歴として読む |
| doc.edit／doc.write の rot | 許したまま。SKILL で「すでにある部品を倒す変更は道具で行い、rot は新しく作る部品の向き決めに使う」と決める。host は拒まない |
| 受領 | 保存しない（project が無い下書きでも使えるようにする）。再送の再生は無い（担当の requestId は毎回新しい） |
| 呼び出し元 | 担当（specialist origin）だけ。画面からは `origin_not_allowed` |

## 4. 規則

### 4.1 回転と軸

`a` は倒す向きの軸（`±x` なら x、`±y` なら y）。`S` は倒す前の断面の範囲、`B` は倒す前の部品の範囲（実測）。

| topToward | rot |
| --- | --- |
| `+y` | `rot(-degrees, 0, 0)` |
| `-y` | `rot(degrees, 0, 0)` |
| `+x` | `rot(0, degrees, 0)` |
| `-x` | `rot(0, -degrees, 0)` |

| keep | 軸の `a` 座標 | 軸の z | 高さの合わせ（最後の move の z に足す量） |
| --- | --- | --- | --- |
| `bottom` | 下端の断面の、倒す側の端（`+` なら `S下.max[a]`、`-` なら `S下.min[a]`） | `B.min.z` | `B.min.z − 回転だけの形の min.z` |
| `top` | 上端の断面の、倒す側と反対の端（`+` なら `S上.min[a]`、`-` なら `S上.max[a]`） | `B.max.z` | `B.max.z − 回転だけの形の max.z` |
| `center` | `(B.min[a] + B.max[a]) / 2` | `(B.min.z + B.max.z) / 2` | 0 |

### 4.2 測り方

| 値 | 求め方 |
| --- | --- |
| 高さ `h` | `B.max.z − B.min.z`。0.01 未満は `tilt_measure_failed` |
| 内側への寄せ `ε` | `max(h × 0.001, 0.002)` |
| 上端の断面 | `section(部品, round3(B.max.z − ε))`、下端は `section(部品, round3(B.min.z + ε))`。スクリプトの末尾に2行足した測定用の文（保存しない）を評価し、`inspect.queries` から `section(<部品>, z=<toFixed(3)>):` で始まる**最後の**行を読む |
| 断面の行の読み方 | `/loops=(\d+) .*xy=\[(-?[\d.]+),(-?[\d.]+)\]\.\.\[(-?[\d.]+),(-?[\d.]+)\]/`。行が無い・`loops=0` は `tilt_measure_failed` |
| 倒す前の上端の点 | `[上端の断面の x 中心, y 中心, B.max.z]`、下端の点は `[下端の断面の x 中心, y 中心, B.min.z]`（各 round3） |
| 倒した後の点 | 測定用の文に目印 `eumenes_tilt_top`・`eumenes_tilt_bottom`（`box(1, 1, 1, at=(前の点))` に、足す行と同じ `move \| rot \| move`、高さの合わせ無し）を足して評価し、範囲の中心に高さの合わせを z へ足す |
| 向きの確かめ | `((後の上端[a] − 後の下端[a]) − (前の上端[a] − 前の下端[a])) × 符号 > 0`（符号は `+` が 1、`-` が −1） |
| 数値の書式 | スクリプトへ書く数値・返す数値は小数3桁に丸め、`-0` は `0` にする（`forma.ts` の `fmt` と同じ見え方） |

評価は3回: 断面の測定、回転だけの形＋目印の測定、足した後のスクリプトの検査（`checkFormaScript`。この実測が新しい版の `inspect_json` になる）。目印の名前が実測の部品名とぶつかる場合は `tilt_measure_failed`。

### 4.3 足す行

```
<部品> = <部品> | move(<−軸>) | rot(<rx>, <ry>, 0) | move(<＋軸、z は高さの合わせ込み>)  # [tilt] topToward=<向き> degrees=<角度> keep=<keep>
```

move は倒す向きの軸と z だけを動かす（`±y` なら `move(0, y, z)`、`±x` なら `move(x, 0, z)`）。`#` の前は空白2つ。

### 4.4 保存

| 条件 | 結果 |
| --- | --- |
| すべて通った | `script` に1行足し、`inspect_json` を新しい実測に、`draft_revision` を +1、`rejected_json` を null にする。`title` は変えない。`bumpRevision` を呼ぶ |
| どこかで拒んだ | 何も保存しない（版も rejected も変えない） |

## 5. 契約

### 5.1 入力 schema（新しいキー `parametric3dTiltPart`）

`api/domains/capabilities/contracts/parametric3d.ts` に足す。

```ts
/** The specialist's tilt-part tool: the host writes the rotation; the model names the part, the way its top goes, the angle and what stays. */
export const parametric3dTiltPart = z.strictObject({
	part: z
		.string()
		.regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/)
		.describe("倒す部品の名前。実測ブロックにある部品名"),
	topToward: z
		.enum(["+x", "-x", "+y", "-y"])
		.describe(
			"部品の上面の中心を動かす水平の向き（世界座標）。その向きの側が下がり、反対側が上がる",
		),
	degrees: z
		.number()
		.gt(0)
		.max(90)
		.describe("今の姿勢から追加で倒す角度（度）"),
	keep: z
		.enum(["bottom", "top", "center"])
		.describe(
			"動かさない所。bottom: 最下点の高さと倒す側の下の縁。top: 最上点の高さと反対側の上の縁。center: 部品の中心",
		),
});
```

### 5.2 domain（`api/domains/parametric3d/service/tilt.ts`、新規）

```ts
export type TiltInput = {
	part: string;
	topToward: "+x" | "-x" | "+y" | "-y";
	degrees: number;
	keep: "bottom" | "top" | "center";
};
type Vec3 = [number, number, number];
export type TiltOutcome = {
	revision: number;
	part: string;
	topToward: TiltInput["topToward"];
	degrees: number;
	keep: TiltInput["keep"];
	pivot: { axis: "x" | "y"; at: number; z: number };
	top: { before: Vec3; after: Vec3 };
	bottom: { before: Vec3; after: Vec3 };
	/** after − before of the top point. */
	topMoved: Vec3;
};

/** Pure: the appended statement and the measuring script for one tilt (no I/O). */
export function planTilt(/* part range, end sections, input */): {
	pivot: TiltOutcome["pivot"];
	ops(lift: number): string; // "move(...) | rot(...) | move(...)"
	line(lift: number): string; // the statement with its "# [tilt]" comment
};

export function tiltInTransaction(
	db: Database,
	executor: FormaExecutor,
	caller: Caller,
	workRef: string,
	input: TiltInput,
): TiltOutcome;
```

`createParametric3d` に `tiltInTransaction: (db, caller, workRef, input) => tiltInTransaction(db, executor, caller, workRef, input)` を足す。

`contracts/index.ts` の `Parametric3dError` に任意の `detail` を足す。

```ts
export class Parametric3dError extends Error {
	constructor(
		readonly code: string,
		readonly detail?: string,
	) {
		super(code);
	}
}
export function fail(code: string, detail?: string): never {
	throw new Parametric3dError(code, detail);
}
```

### 5.3 adapter（`parametric3d-adapter.ts`）

| 項目 | 値 |
| --- | --- |
| 操作名 | `parametric3d.tilt` |
| describe | `{ inputSchemaRef: "builtin:parametric3dTiltPart", effect: "write" }` |
| 呼び出し元 | `caller.kind !== "specialist"` は `origin_not_allowed` |
| 生存の確認 | `requireLiveSession(db, caller.workRef, requestId, request.origin)`（restore と同じ） |
| 呼ぶ domain 操作 | `service.tiltInTransaction(db, caller, caller.workRef, parseInput(parametric3dTiltPart, request.input))` |
| 結果 | `receipt: { workRef, state: "tilted", revision }`、`receiptRef: { owner: "parametric3d", operationId: requestId, digest: sha256Hex(JSON.stringify(receipt)) }`、`resultRefs: []`、`replay: false`、`answerContext` は下の形。既存の `result()`（projectId 必須）は使わない |

`answerContext`（担当に返る結果。`document` は `service.documentInTransaction(db, workRef).text`）:

```ts
{ state: "tilted"; revision: number; part: string; topToward: string; degrees: number; keep: string;
  pivot: { axis: "x" | "y"; at: number; z: number };
  top: { before: Vec3; after: Vec3 }; bottom: { before: Vec3; after: Vec3 }; topMoved: Vec3;
  document: string }
```

### 5.4 拒否の code

| code | いつ | detail |
| --- | --- | --- |
| `origin_not_allowed` | 画面からの呼び出し | なし |
| `turn_not_current` | work がこのターンのものでない（`caller.workRef !== row.id` か `busy_run_id !== caller.runId`） | なし |
| `work_not_found` | work が無い | なし |
| `script_empty` | 下書きのスクリプトが空、または実測が無い | なし |
| `part_not_found` | `part` が最新の実測に無い | `部品: seat, ledge, back`（200字まで） |
| `tilt_measure_failed` | 高さが 0.01 未満、断面の行が読めない・`loops=0`、目印が実測に無い、目印の名前がぶつかる | なし |
| `forma_eval_failed` | 測定用の文か足した後のスクリプトを Forma が拒んだ | Forma のエラー文（200字まで） |
| `script_too_large`・`forma_unavailable` | `checkFormaScript` が返した code をそのまま | なし |
| `tilt_direction_unverified` | 4.2 の向きの確かめが通らない | なし |
| `specialist_invalid_arguments` | 入力が schema に合わない（host の既存の検査） | 既存 |

### 5.5 bundle の新しい revision（`parametric3d.bundle.json`。既存の revision は1字も変えない）

| 定義 | 新 revision | 変える内容 |
| --- | --- | --- |
| tool `parametric3d.tilt-part` | `@1` | 新規。`schemaKey: "parametric3dTiltPart"`、`backend: "parametric3d"` |
| profile `parametric3d.studio` | `@3` | `@2` の「定義を変えるのは文書ツール（doc.edit・doc.write）と、保存版に戻す道具だけ。」を「定義を変えるのは文書ツール（doc.edit・doc.write）と、保存版に戻す道具、部品を倒す道具だけ。」にする。他は同じ |
| skill `parametric3d.studio` | `@7` | 下の文面 |
| package `parametric3d.studio` | `@7` | `profile@3`・`skill@7`、`toolRevisionIds` に `tool:parametric3d.tilt-part@1` を足す（dependencies も） |
| binding `parametric3d.studio` | `@5` | `@4` の `tools` に `{ "toolRevisionId": "tool:parametric3d.tilt-part@1", "operationId": "parametric3d.tilt", "inputSchemaRef": "builtin:parametric3dTiltPart" }` を足し、`agent.turn.retries` に `"parametric3d.tilt-part": 1` を足す。他は同じ |
| toolchain `parametric3d.studio` | `@8` | `packageRevisionId`・dependencies を `package@7`、`bindingRevisionId` を `binding@5`。他は `@7` と同じ |
| artifact `parametric3d.workspace` | `@2` のまま | 変更なし |

tool の `title` は「部品を倒す」。`summary`:

```
すでにある部品を倒す・起こす・傾ける。渡すのは部品名（part）、上面の中心を動かす水平の向き（topToward: +x・-x・+y・-y）、今の姿勢から追加する角度（degrees）、動かさない所（keep: bottom・top・center）。回転の符号と軸の位置は host が決め、スクリプトの末尾に # [tilt] の付いた1行を足して新しい版にする。結果の top・bottom の before／after は実測の位置、topMoved は上端の移動量。結果の revision と document が、同じターンの次の doc.edit の基になる。part_not_found のときは detail の部品名から選び直す。
```

skill `@7` は `@6` の「言語」の最後の項目（「回転は右手系。…上端の位置を確かめる。」）を次の3項目に置き換える。他の文は `@6` と同じ。

```
- 回転は右手系。基本形の括弧の中の rot= は部品の中心まわり、`|` の後の rot(...) は原点まわりに回るので部品の位置も動く。rot は新しく作る部品の向き決めに使う。
- すでにある部品を倒す・起こす・傾ける変更は、doc.edit・doc.write で rot を書かず、部品を倒す道具で行う。向き（topToward）は、上面を寄せたい側にある部品のスクリプト上の座標から、世界座標の +x・-x・+y・-y のどれかに決める。角度は今の姿勢から追加する量で、戻すときは逆向きに同じ角度を渡す。返答の向きと移動量は、結果の top・bottom の before／after と topMoved の値から伝える。
- `# [tilt]` の付いた行は道具が足した行で、これまでに倒した履歴として読む。倒した後の形を確かめる section()・clearance() は、その行より後ろに書く。
```

## 6. 実例（実 Forma CLI 0.4.5 の出力）

倒す前の文書（版1）:

```
units("mm")
seat = box(400, 400, 20, z0=400)
ledge = box(400, 20, 30, at=(0, -80, 0), z0=420)
back = box(400, 20, 450, at=(0, 180, 0), z0=420)
# [inspect] back: size=[400, 20, 450] volume=3600000 watertight=true tris=12
# [inspect] ledge: size=[400, 20, 30] volume=240000 watertight=true tris=12
# [inspect] seat: size=[400, 400, 20] volume=3200000 watertight=true tris=12
# [inspect] contact: back<->seat kind=FlushContact min_distance=0
# [inspect] contact: ledge<->seat kind=FlushContact min_distance=0
# [inspect] finding: warn EXTREME_ASPECT back: extreme aspect ratio (22.5:1 > 20.0:1)
```

道具の入力:

```json
{ "part": "back", "topToward": "+y", "degrees": 10, "keep": "bottom" }
```

host が評価する測定用の文（保存しない）。1回目はスクリプトの後に:

```
section(back, 869.55)
section(back, 420.45)
```

読む行:

```
section(back, z=869.550): loops=1 area=8000.0000 perim=840.0000 xy=[-200.000,170.000]..[200.000,190.000] size=[400.000,20.000]
section(back, z=420.450): loops=1 area=8000.0000 perim=840.0000 xy=[-200.000,170.000]..[200.000,190.000] size=[400.000,20.000]
```

2回目はスクリプトの後に:

```
back = back | move(0, -190, -420) | rot(-10, 0, 0) | move(0, 190, 420)
eumenes_tilt_top = box(1, 1, 1, at=(0, 180, 870)) | move(0, -190, -420) | rot(-10, 0, 0) | move(0, 190, 420)
eumenes_tilt_bottom = box(1, 1, 1, at=(0, 180, 420)) | move(0, -190, -420) | rot(-10, 0, 0) | move(0, 190, 420)
```

実測: `back` の min.z = 420（高さの合わせ 0）、`eumenes_tilt_top` の範囲 `[-0.5,257.714,864.321]..[0.5,258.873,865.479]`、`eumenes_tilt_bottom` の範囲 `[-0.5,179.573,421.157]..[0.5,180.731,422.316]`。

倒した後の文書（版2。`answerContext.document`）:

```
units("mm")
seat = box(400, 400, 20, z0=400)
ledge = box(400, 20, 30, at=(0, -80, 0), z0=420)
back = box(400, 20, 450, at=(0, 180, 0), z0=420)
back = back | move(0, -190, -420) | rot(-10, 0, 0) | move(0, 190, 420)  # [tilt] topToward=+y degrees=10 keep=bottom
# [inspect] back: size=[400, 97.838, 446.636] volume=3600000 watertight=true tris=12
# [inspect] ledge: size=[400, 20, 30] volume=240000 watertight=true tris=12
# [inspect] seat: size=[400, 400, 20] volume=3200000 watertight=true tris=12
# [inspect] contact: back<->seat kind=FlushContact min_distance=0
# [inspect] contact: ledge<->seat kind=FlushContact min_distance=0
```

担当に返る結果（`document` は上の文書）:

```json
{
  "state": "tilted",
  "revision": 2,
  "part": "back",
  "topToward": "+y",
  "degrees": 10,
  "keep": "bottom",
  "pivot": { "axis": "y", "at": 190, "z": 420 },
  "top": { "before": [0, 180, 870], "after": [0, 258.294, 864.9] },
  "bottom": { "before": [0, 180, 420], "after": [0, 180.152, 421.736] },
  "topMoved": [0, 78.294, -5.1],
  "document": "…"
}
```

同じ形に続けて倒したときの足す行と、後の `back` の範囲:

| 順 | 入力 | 足す行（`# [tilt]` の前まで） | 後の範囲（y・z） |
| --- | --- | --- | --- |
| 2 | `+y` 5 `bottom` | `back = back \| move(0, -190.079, -420) \| rot(-5, 0, 0) \| move(0, 190.079, 419.993)` | y 170.682〜306.469、z 420〜859.843 |
| 3 | `-y` 15 `bottom` | `back = back \| move(0, -188.358, -420) \| rot(15, 0, 0) \| move(0, 188.358, 419.575)` | y 169.944〜189.944、z 420〜870（元の大きさ 400×20×450 に戻る。y のずれ 0.056） |

版1の形に対する、ほかの `keep`・向きの足す行:

| 入力 | 足す行（`# [tilt]` の前まで） | 上端 before → after |
| --- | --- | --- |
| `back` `+y` 10 `top` | `back = back \| move(0, -170, -870) \| rot(-10, 0, 0) \| move(0, 170, 870)` | `[0,180,870]` → `[0,179.848,868.264]`（下端は `[0,101.706,425.1]` へ） |
| `back` `+y` 10 `center` | `back = back \| move(0, -180, -645) \| rot(-10, 0, 0) \| move(0, 180, 645)` | `[0,180,870]` → `[0,219.071,866.582]` |
| `ledge` `-x` 8 `bottom` | `ledge = ledge \| move(200, 0, -420) \| rot(0, -8, 0) \| move(-200, 0, 420)` | `[0,-80,450]` → `[-6.122,-80,477.543]` |
| `ledge` `-y` 8 `bottom` | `ledge = ledge \| move(0, 90, -420) \| rot(8, 0, 0) \| move(0, -90, 420)` | `[0,-80,450]` → `[0,-84.273,451.1]` |

実会話で起きた形（`back` に `rot=(10, 0, 0)` が書かれ、前へ倒れている）に `+y` 20 `bottom`:

| 項目 | 値 |
| --- | --- |
| 足す行 | `back = back \| move(0, -211.758, -420) \| rot(-20, 0, 0) \| move(0, 211.758, 422.606)` |
| 上端 | `[0,149.551,866.636]` → `[0,306.061,863.583]` |
| 下端 | `[0,210.451,420]` → `[0,210.53,423.053]` |

## 7. 変更するファイルと区分

担当は一人で通して行う（domain・契約・adapter・bundle は契約でつながっているので**分けない**）。順番は上から。

| 順 | ファイル | 変更 | 区分 |
| --- | --- | --- | --- |
| 1 | `api/domains/parametric3d/contracts/index.ts` | `Parametric3dError`・`fail` に `detail` | domain |
| 1 | `api/domains/parametric3d/service/tilt.ts`（新規） | `planTilt`・測定・`tiltInTransaction`（4章の規則すべて） | domain |
| 1 | `api/domains/parametric3d/service/index.ts` | `tiltInTransaction` を service に足す | domain |
| 1 | `api/domains/parametric3d/test/tilt.test.ts`（新規） | 8章の固定試験 | domain の試験 |
| 2 | `api/domains/capabilities/contracts/parametric3d.ts` | `parametric3dTiltPart` | 入力 schema |
| 3 | `api/application/media/parametric3d-adapter.ts` | 操作 `parametric3d.tilt`（describe と `invokeInTransaction` の case） | adapter（domain 操作を呼ぶだけ） |
| 3 | `api/application/media/parametric3d-adapter.test.ts` | 操作の一覧、担当からの成功、画面からの拒否 | adapter の試験 |
| 4 | `api/domains/capabilities/bundles/parametric3d.bundle.json` | 5.5 の新 revision を**足す** | bundle |
| 5 | `docs/parametric3d.md` | 「担当の道具」の行に `parametric3d.tilt-part` を足す（入力・結果・足す行・拒否の code）、「確認」に `tilt.test.ts` | 文書 |

共有ファイル（依頼元が最後に編集する）:

| ファイル | 変更 |
| --- | --- |
| `api/domains/capabilities/contracts/index.ts` | `parametric3dTiltPart` の import・export と、`parametric3dRestoreVersion` の並び（313〜318行のあたり）への登録 |
| `spec/README.md` | この設計書の行 |

触らないもの: `forma.ts` の `parseObservation`・`inspectBlock`、`FormaExecutor`、dialogue domain、Web、migration、`node_modules/forma-3d`。

着手時の注意: `parametric3d.bundle.json` と `docs/parametric3d.md` は他の作業の未 commit の変更を含む。既存の内容は変えず、足すだけにする。

## 8. 固定試験

`api/domains/parametric3d/test/tilt.test.ts`。実 CLI の試験は既存と同じく `createFormaCliExecutor()` を使い、`available()` が false ならそのケースだけ飛ばす。数値の許容差は 0.01。

| 試験（実 Forma CLI） | 確かめること |
| --- | --- |
| 座面の上の背もたれを `+y` 10 `bottom` | 足した行が6章の文字列と一致。結果の `top.after` が `[0, 258.294, 864.9]`、`topMoved[1] > 0`。`back` の min.z が 420。実測に `back<->seat` の `FlushContact` が残る。版が +1、文書の末尾2行目以降が実測ブロック |
| 続けて `+y` 5、`-y` 15 | 最後の `back` の size が `[400, 20, 450]`、min.y が 170 から 0.2 以内 |
| `keep` が `top`・`center` | 足した行が6章の表と一致。`top` は max.z が 870 のまま |
| 4つの向き | 高い箱を `+x`・`-x`・`+y`・`-y` に倒し、`top.after` が `top.before` から頼んだ向きへ動く（符号の規則の固定） |
| 平たい板を `-x` 8 | `top.after` が `[-6.122, -80, 477.543]` |
| 前へ倒れた背もたれ（`rot=(10, 0, 0)`）を `+y` 20 | `top.before[1] < bottom.before[1]`、`top.after[1] > bottom.after[1]` |
| 円柱の支柱を `+x` 12 | 足した行が `post = post \| move(-23, 0, -5) \| rot(0, 12, 0) \| move(23, 0, 5)`、`base<->post` の `FlushContact` が残る（`base = cyl(40, 5, z0=0, segs=64)`、`post = cyl(3, 60, z0=5, at=(20, 0, 0))`） |

| 試験（差し替えた executor） | 確かめること |
| --- | --- |
| 無い部品名 | `part_not_found`、`detail` が `部品: ` で始まり実測の部品名を含む。版は変わらない |
| 空の下書き | `script_empty` |
| 別の run・別の work | `turn_not_current` |
| 断面の行を返さない executor | `tilt_measure_failed`。版は変わらない |
| 目印を逆向きに返す executor | `tilt_direction_unverified`。版は変わらない |
| 足した後の評価を拒む executor | `forma_eval_failed`、`detail` にエラー文 |

`parametric3d-adapter.test.ts`:

| 試験 | 確かめること |
| --- | --- |
| describe | 操作の一覧に `parametric3d.tilt` |
| 担当からの呼び出し | `answerContext` に `state: "tilted"`・数値の `revision`・`document`。`resultRefs` は空 |
| 画面からの呼び出し | `origin_not_allowed` |

確認の手順:

```sh
bun run toolchain:bundle -- check api/domains/capabilities/bundles/parametric3d.bundle.json
bun test api/domains/parametric3d/test/tilt.test.ts api/application/media/parametric3d-adapter.test.ts
bun run verify -- --domain parametric3d
bun run verify -- --domain capabilities
bun scripts/size-budget.ts api/domains/parametric3d/service/tilt.ts api/application/media/parametric3d-adapter.ts
```

## 9. 実会話での確かめ方

利用者の指示があってから行う。反映は `bun run dev:apply`。§8.1 と同じく、画面を開いた状態で検証用の会話（`debug-3d-tilt-1210a` など）へ `chat --json --conversation <検証用ID>` で発言を送る。

| 見る所 | 合格 |
| --- | --- |
| 「寝かせて」の回の担当の操作 | `parametric3d.tilt-part` を呼び、doc.edit／doc.write で rot を書いていない |
| 入力の `topToward` | 受け（ledge）と反対側の向き（背もたれが +y 側なら `+y`） |
| 下書きのスクリプト | 末尾に `# [tilt]` の行。`rot(` の第1引数が負（`+y` の場合） |
| 返答 | 向きと移動量が結果の `top`・`topMoved` と合う |
| 続けて角度を言い直した回 | 追加の角度として道具を呼ぶか、合計か追加かを尋ねる（どちらも可） |
| ログ | `bun run logs -- --level warn` に `specialist_operation_refused` が続いていない（出た場合は `validationCode` を記録） |

固定試験・実会話・実機器の結果は分けて記録する。

## 10. リスクと未確認

| 事柄 | 内容 |
| --- | --- |
| 担当が道具を使わず rot を書く | host は拒まない。実会話で起きたら件数を記録する。拒む処理は別の設計になる |
| 向きの取り違え | 符号は host が決めるが、世界座標のどちらが「後ろ」かは担当がスクリプトの座標から決める。実測ブロックは大きさだけで位置を持たない。取り違えが実会話で出たら、実測ブロックに位置を足すかを別に決める |
| 担当が後で文書を書き直す | doc.write で `# [tilt]` の行が消える・rot に畳まれることがある。足した行の軸は数値で固定なので、後から元の定義の寸法や位置を変えると軸がずれる |
| 部品を使う行が前にある | 末尾に足すので、それより前の `section()`・`clearance()`・`on(部品)` は倒す前の形を見る。SKILL `@7` で照会を後ろに書かせる。`on()` で載せた部品は付いてこない |
| 照会が多いスクリプト | `parseObservation` は `query:` を先頭16行までしか残さない。スクリプト自身の照会が15行以上あると測定の行が切れ、`tilt_measure_failed` になる |
| 断面の行の書式 | Forma の表示文を正規表現で読む。版は 0.4.5 に固定で、実 CLI の固定試験が書式の変化を検出する |
| 接し方 | `bottom` で接触が残るのは、平らな面に載り、その面の範囲内にある場合。面の端からはみ出した部品は `contact:` が消え `isolated:` に挙がることがある（Forma の判定）。担当は従来どおり実測ブロックで判断する |
| 繰り返しの誤差 | 倒して戻すと 0.1mm 未満ずれる（断面を端から ε 内側で測るため。+10・+5・−15 で y が 0.056） |
| 単位 | mm 以外の単位で高さが 0.01 未満の形は `tilt_measure_failed` になる。SKILL は mm を必須にしている |
| transaction の中の CLI | 1回の操作で CLI を3回動かす（既存の文書の検査は1回）。評価の上限は1回 30秒（`limits.formaTimeoutMs`） |
| 未確認 | `skill@6`・`toolchain@7` などが DB に適用済みかは見ていない（bundle は未 commit）。適用済みとして新しい番号にした |
| 未確認 | `bun run verify -- --domain parametric3d` が `test/tilt.test.ts` を拾うか（domain の試験ディレクトリ単位と見ているが、実行していない） |
| 未確認 | 担当への道具の説明に zod の `.describe()` が載るか（`browser.ts` に前例があるので載ると見ている）。載らない場合も `summary` に同じ説明がある |

## 11. 実装の記録（2026-12-10）

設計どおりに実装した（`service/tilt.ts`・adapter の `parametric3d.tilt`・schema `parametric3dTiltPart`・bundle の新 revision）。独立レビューを受けて、設計から次の点を変えた。

| 変えた点 | 理由 |
| --- | --- |
| `forma_eval_failed` の detail は Forma のエラー文でなく固定文「Formaが倒した後のスクリプトを評価できませんでした。」 | detail はログの `repairHint` にも出る。Forma の文は担当のスクリプト（利用者の言葉を含みうる）を引用することがある |
| `degrees` の下限を 0.01 にした（`gt(0)` から） | 小数3桁に丸めると 0 度になり、理由の分からない `tilt_direction_unverified` になる |
| skill `@7` の `# [tilt]` の項目に「今回の依頼の分の `# [tilt]` の行がすでにあれば、もう一度倒さない。倒す部品を前の行で結合・切削に使った部品は、倒す前の形のまま残る。」を足した | 採用されなかったターンのやり直しで二度倒すことを防ぐ。末尾に足す方式で残る形を担当が知れるようにする |

固定試験: `api/domains/parametric3d/test/tilt.test.ts` 11件（実 Forma CLI 7件を含む。§8 の表のとおり）、`parametric3d-adapter.test.ts` に1件。回転の符号を逆にすると11件中6件が落ちることを確かめた。`bun run verify -- --domain parametric3d`・`--domain capabilities` は通った。残るリスクは §10 のとおり（transaction の中で Forma を3回動かす点もそのまま）。

### 11.1 実会話の確認（2026-12-10、`dev:apply` の後）

`chat` と同じ API で、画面を開いた状態の検証用会話へ送った（台座を作る → 「背もたれを10度くらい後ろへ寝かせてください。」、または作る依頼に傾きを含める）。

| 会話 | skill | 結果 |
| --- | --- | --- |
| `debug-3d-tilt-1210a` | `@7` | 道具を使った。`topToward=+y`（背もたれは +y 側）、`rot(-10, 0, 0)`、返答「背もたれを奥側へ10度寝かせました。」。向きは正しい |
| `debug-3d-tilt-1210b` | `@7` | 道具は正しく `+y` で倒したが、最初に作るときに担当が `rot=(10,0,0)`（前へ傾く）で背もたれを作っていたため、結果はまっすぐ。作るときの符号の誤りが残った → skill `@8` |
| `debug-3d-tilt-1210c` | `@8` | まっすぐ作り、道具で `+y` へ10度。返答「背もたれの下端を保ち、上端を奥側へ10度倒しました。」。正しい |
| `debug-3d-tilt-1210d` | `@8` | 作る依頼に「15度後ろへ傾いた背もたれ」。まっすぐ作ったところで doc.write の text でターンが終わり、傾きは入らなかった（返答「…実測で確認します。」） → skill `@9` |
| `debug-3d-tilt-1210e` | `@9` | 同じ依頼で同じ結果（返答「背もたれを後方へ15度傾けます。」で終わり、傾きは入らない）。**未解決** |

まとめ: すでにある部品を倒す依頼では、5回中、道具を使った3回すべてで向きが正しかった（以前は 1210b・c・d の3回すべて逆）。作る依頼に傾きが含まれる場合は、担当が doc.write に text を付けてターンを終えるため、同じターンで倒すところまで進まない（SKILL の書き足しでは直らなかった）。次の手は、文書を書いた操作の text でターンを終える規則（spec §6.3）の扱いを変えることで、設計変更になる。ほかに、作った部品が浮いている（`isolated:`）まま完了と言う例が 1210a・c・d で見えた（倒す操作とは別の、作るときの問題）。


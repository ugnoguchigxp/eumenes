/** bun preview.ts : glb/ の全種を埋めた、1ファイルで開ける確認ページ preview.html を作る。 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { modelOf, workOf } from "../workshop";
const root = workOf("birds"),
	names = {
		kite: "トビ",
		crow: "カラス",
		sparrow: "スズメ",
		gull: "カモメ",
		blacktail: "ウミネコ",
		chicken: "ニワトリ",
		pigeon: "ハト",
	};
const birds = Object.fromEntries(
	Object.entries(names).map(([id, ja]) => {
		const b = readFileSync(modelOf("birds", `${id}.glb`));
		return [
			id,
			{ ja, kb: (b.length / 1024).toFixed(1), data: b.toString("base64") },
		];
	}),
);
const built = await Bun.build({
	entrypoints: [join(import.meta.dir, "view.ts")],
	target: "browser",
	minify: true,
});
if (!built.success) throw Error(built.logs.join("\n"));
const js = (await built.outputs[0]!.text()).replaceAll(
	"</script",
	"<\\/script",
);
await Bun.write(
	join(root, "preview.html"),
	`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>鳥7種</title>
<style>
*{box-sizing:border-box}html,body{margin:0;height:100%}body{display:grid;grid-template-rows:auto 1fr;font:15px/1.6 system-ui,"Hiragino Sans",sans-serif;color:#22292e;background:#e9ecec}
header{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:center;padding:10px 16px;border-bottom:1px solid #c5cbcc}
.row{display:flex;flex-wrap:wrap;gap:4px}.row[hidden]{display:none}#say{margin:0;flex-basis:100%;color:#4c565b}
button{font:inherit;padding:5px 12px;border:1px solid #aab2b5;border-radius:6px;background:#f7f8f8;color:inherit;cursor:pointer}button:hover{background:#fff}
button[aria-pressed=true]{background:#33444d;border-color:#33444d;color:#fff}button:focus-visible{outline:2px solid #2d6f93;outline-offset:2px}
#stage{min-height:0;overflow:hidden}canvas{display:block;touch-action:none}
</style>
<header><div class="row" id="modes"><button data-mode="far">遠くから</button><button data-mode="ground">地面</button></div>
<div class="row" id="clips" hidden></div>
<div class="row"><button data-speed="1" aria-pressed="true">実際の速さ</button><button data-speed="0.2" aria-pressed="false">5分の1</button></div><p id="say">読み込んでいます。</p></header>
<main id="stage"></main><script>const BIRDS=${JSON.stringify(birds)}</script><script type="module">${js}</script></html>`,
);
console.log(join(root, "preview.html"));

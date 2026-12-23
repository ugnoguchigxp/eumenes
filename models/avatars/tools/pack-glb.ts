import { mkdir, mkdtemp, realpath, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { packGlb } from "./glb/pack";

const help = `使い方
  bun tools/pack-glb.ts MODEL.blend --out MODEL.glb
  bun tools/pack-glb.ts SOURCE.glb --out MODEL.glb

--controls FILE.json    操作の対応表を埋め込む
--animation-mode MODE   Blender の動作の書き出し方（既定 ACTIONS、例 NLA_TRACKS）
--ao-script FILE.py     圧縮前に指定の Blender スクリプトを実行（入力 GLB、出力 GLB の順）
--blender PATH          Blender の実行ファイル（既定 blender）
`;

async function runBlender(binary: string, args: string[]) {
	let subprocess: ReturnType<typeof Bun.spawn<"ignore", "pipe", "pipe">>;
	try {
		subprocess = Bun.spawn(
			[
				binary,
				"--background",
				"--factory-startup",
				"--disable-autoexec",
				...args,
			],
			{
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			},
		);
	} catch (error) {
		throw Error(
			`Blender を起動できません。${binary} または --blender の指定を確認してください。`,
			{ cause: error },
		);
	}
	const [status, stdout, stderr] = await Promise.all([
		subprocess.exited,
		new Response(subprocess.stdout).text(),
		new Response(subprocess.stderr).text(),
	]);
	if (status !== 0)
		throw Error(
			`Blender の処理が失敗しました（${status}）。\n${`${stderr}\n${stdout}`.trim()}`,
		);
}

async function main() {
	const { positionals, values } = parseArgs({
		args: process.argv.slice(2),
		allowPositionals: true,
		options: {
			out: { type: "string" },
			controls: { type: "string" },
			"animation-mode": { type: "string" },
			"ao-script": { type: "string" },
			blender: { type: "string", default: "blender" },
			help: { type: "boolean", short: "h" },
		},
	});
	if (values.help) {
		console.log(help);
		return;
	}
	const [input] = positionals;
	if (positionals.length !== 1 || !input || !values.out) throw Error(help);
	const source = await realpath(input);
	const extension = extname(source).toLowerCase();
	const output = resolve(values.out);
	const blender = values.blender;
	if (
		![".blend", ".glb"].includes(extension) ||
		!output.toLowerCase().endsWith(".glb")
	)
		throw Error("入力に .blend または .glb、出力に .glb を指定してください。");
	const mode = values["animation-mode"] ?? "ACTIONS";
	if (
		!["ACTIONS", "ACTIVE_ACTIONS", "NLA_TRACKS", "BROADCAST", "SCENE"].includes(
			mode,
		)
	)
		throw Error(
			"--animation-mode は ACTIONS、ACTIVE_ACTIONS、NLA_TRACKS、BROADCAST、SCENE のいずれかです。",
		);
	if (values["animation-mode"] && extension !== ".blend")
		throw Error("--animation-mode は .blend の書き出しで使います。");

	await mkdir(dirname(output), { recursive: true });
	const outputDir = await realpath(dirname(output));
	const destination = join(outputDir, basename(output));
	if (
		source === destination ||
		source === (await realpath(destination).catch(() => undefined))
	)
		throw Error("出力先には元ファイルと別の GLB を指定してください。");

	const scratch = await mkdtemp(join(tmpdir(), "wb-glb-pack-"));
	try {
		let raw = source;
		if (extension === ".blend") {
			raw = join(scratch, "source.glb");
			await runBlender(blender, [
				source,
				"--python-exit-code",
				"1",
				"--python",
				join(import.meta.dir, "glb", "export.py"),
				"--",
				raw,
				mode,
			]);
		}
		if (values["ao-script"]) {
			const baked = join(scratch, "baked.glb");
			await runBlender(blender, [
				"--python-exit-code",
				"1",
				"--python",
				await realpath(values["ao-script"]),
				"--",
				raw,
				baked,
			]);
			raw = baked;
		}
		const original = Buffer.from(await Bun.file(raw).arrayBuffer());
		const mapping = values.controls
			? await Bun.file(values.controls).json()
			: undefined;
		const result = await packGlb(original, mapping);
		const publish = await mkdtemp(join(outputDir, ".wb-glb-pack-"));
		try {
			const candidate = join(publish, "packed.glb");
			await Bun.write(candidate, result.packed);
			await rename(candidate, destination);
		} finally {
			await rm(publish, { recursive: true, force: true });
		}
		console.log(
			JSON.stringify(
				{
					output: destination,
					beforeBytes: original.length,
					afterBytes: result.packed.length,
					savedPercent: Number(
						(100 * (1 - result.packed.length / original.length)).toFixed(2),
					),
					animations: result.clips,
					webpQuality: 70,
					textures: result.textures,
					positionGrid: result.step,
					maxPositionError: result.positionError,
				},
				null,
				2,
			),
		);
	} finally {
		await rm(scratch, { recursive: true, force: true });
	}
}

try {
	await main();
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}

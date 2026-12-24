import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

/**
 * Takes the backdrops in as they are now in the repository beside this one: packs them, lays the
 * tarball under vendor/backdrops and installs it.
 *   bun run vendor:backdrops
 * What is not committed there comes along, so that it can be looked at. The manifest then says
 * `dirty`, and api/application/vendor.test.ts refuses it. If the install fails, all is put back.
 *   bun run vendor:backdrops -- --committed
 * Only what is committed there, while other work lies about unfinished: this can be committed here.
 */
const name = "@eumenes/backdrops";
const folder = "vendor/backdrops";

type Package = { name: string; version: string; files: string[] };
type Manifest = {
	package: string;
	version: string;
	artifact: string;
	sha256: string;
	sizeBytes: number;
	/** The commit it was packed at, and whether what went in differs from that. */
	gitSha: string;
	dirty: boolean;
	source: string;
};

function run(cwd: string, command: string[]) {
	const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd });
	if (exitCode !== 0)
		throw new Error(
			`${command.join(" ")} failed in ${cwd}\n${stderr.toString() || stdout.toString()}`,
		);
	return stdout.toString().trim();
}

function pack(source: string) {
	const out = mkdtempSync(join(tmpdir(), "vendor-backdrops-"));
	try {
		run(source, [process.execPath, "pm", "pack", "--destination", out]);
		const [made] = readdirSync(out);
		if (!made) throw new Error(`${source} packed nothing`);
		return readFileSync(join(out, made));
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
}

/** Lays out what the package is made of as it is in that commit, for as long as `use` takes. */
function atCommit<T>(source: string, sha: string, use: (at: string) => T): T {
	const out = mkdtempSync(join(tmpdir(), "vendor-backdrops-"));
	try {
		const { files } = JSON.parse(
			run(source, ["git", "show", `${sha}:package.json`]),
		) as Package;
		const paths = ["package.json", "README.md", ...files];
		const there = run(
			source,
			["git", "ls-tree", "--name-only", sha, "--"].concat(paths),
		).split("\n");
		const tar = join(out, "commit.tar");
		const at = join(out, "commit");
		mkdirSync(at);
		const archive = ["git", "-c", "tar.umask=022", "archive", "-o", tar, sha];
		run(source, archive.concat("--", there));
		run(at, ["tar", "-xf", tar]);
		return use(at);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
}

/** Where the installed package really lies, if it is installed. */
function installedAt(root: string) {
	const link = join(root, "node_modules", name);
	return existsSync(link) ? realpathSync(link) : undefined;
}

/** Bun keeps the unpacked copy of every tarball that was ever installed. */
function dropOldCopies(root: string) {
	const store = join(root, "node_modules/.bun");
	const now = installedAt(root);
	if (!now?.startsWith(`${realpathSync(store)}/`)) return;
	for (const entry of readdirSync(store))
		if (
			entry.startsWith(`${name.replace("/", "+")}@`) &&
			!now.startsWith(`${join(realpathSync(store), entry)}/`)
		)
			rmSync(join(store, entry), { recursive: true, force: true });
}

export function vendorBackdrops({
	root,
	source,
	committed = false,
	install = () => run(root, [process.execPath, "install"]),
}: {
	root: string;
	source: string;
	/** Leaves out what is not committed there. */
	committed?: boolean;
	install?: () => unknown;
}) {
	const gitSha = run(source, ["git", "rev-parse", "HEAD"]);
	const packed = (at: string) => {
		const their = JSON.parse(
			readFileSync(join(at, "package.json"), "utf8"),
		) as Package;
		if (their.name !== name) throw new Error(`${source} is not ${name}`);
		return { their, bytes: pack(at) };
	};
	const { their, bytes } = committed
		? atCommit(source, gitSha, packed)
		: packed(source);
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const artifact = `eumenes-backdrops-${their.version}-${sha256.slice(0, 12)}.tgz`;
	const manifest: Manifest = {
		package: name,
		version: their.version,
		artifact,
		sha256,
		sizeBytes: bytes.length,
		gitSha,
		dirty:
			!committed &&
			!!run(source, [
				"git",
				"status",
				"--porcelain",
				"--",
				...["package.json", "README.md", ...their.files]
					.filter((path) => existsSync(join(source, path.replace(/^!/, ""))))
					.map((path) => path.replace(/^!/, ":(exclude)")),
			]),
		source: "https://github.com/ugnoguchigxp/eumenes_background_theme",
	};
	const at = (path: string) => join(root, path);
	const paths = {
		manifest: at(`${folder}/manifest.json`),
		tarball: at(`${folder}/${artifact}`),
		settings: at("package.json"),
		lock: at("bun.lock"),
	};
	const read = (path: string) =>
		existsSync(path) ? readFileSync(path) : undefined;
	const before = {
		manifest: read(paths.manifest),
		settings: readFileSync(paths.settings),
		lock: read(paths.lock),
		tarball: read(paths.tarball),
	};
	const previous = before.manifest
		? (JSON.parse(before.manifest.toString()) as Manifest)
		: undefined;
	const text = before.settings.toString();
	const line = new RegExp(`("${name}": )"[^"]*"`);
	if (!line.test(text)) throw new Error(`package.json does not name ${name}`);
	const settings = text.replace(line, `$1"file:${folder}/${artifact}"`);
	const written = `${JSON.stringify(manifest, null, "\t")}\n`;
	const installed =
		settings === text &&
		!!before.tarball &&
		!!installedAt(root)?.includes(artifact) &&
		!!before.lock?.includes(`${folder}/${artifact}`);
	if (installed) {
		// The same files; at most they have been committed since.
		const changed = before.manifest?.toString() !== written;
		if (changed) writeFileSync(paths.manifest, written);
		return { manifest, previous, changed: changed ? "manifest" : "nothing" };
	}
	mkdirSync(at(folder), { recursive: true });
	try {
		writeFileSync(paths.tarball, bytes);
		writeFileSync(`${paths.tarball}.sha256`, `${sha256}  ${artifact}\n`);
		writeFileSync(paths.manifest, written);
		writeFileSync(paths.settings, settings);
		install();
	} catch (error) {
		const back = (path: string, was: Uint8Array | undefined) =>
			was ? writeFileSync(path, was) : rmSync(path, { force: true });
		back(paths.settings, before.settings);
		back(paths.lock, before.lock);
		back(paths.manifest, before.manifest);
		if (!before.tarball) {
			rmSync(paths.tarball, { force: true });
			rmSync(`${paths.tarball}.sha256`, { force: true });
		}
		try {
			install();
		} catch {
			// The first failure says why; the files are as they were.
		}
		throw error;
	}
	for (const file of readdirSync(at(folder)))
		if (/\.tgz(\.sha256)?$/.test(file) && !file.startsWith(artifact))
			rmSync(at(`${folder}/${file}`));
	dropOldCopies(root);
	return { manifest, previous, changed: "package" };
}

if (import.meta.main) {
	const root = resolve(import.meta.dir, "..");
	const source = resolve(root, "../eumenes_background_theme");
	try {
		const args = process.argv.slice(2).filter((arg) => arg !== "--");
		if (args.length && (args.length !== 1 || args[0] !== "--committed"))
			throw new Error("Usage: bun run vendor:backdrops [-- --committed]");
		if (!existsSync(source))
			throw new Error(
				`${source} is not there: git clone https://github.com/ugnoguchigxp/${basename(source)} beside this repository`,
			);
		const { manifest, previous, changed } = vendorBackdrops({
			root,
			source,
			committed: !!args.length,
		});
		const short = (sha?: string) => sha?.slice(0, 12) ?? "（なし）";
		console.log(
			changed === "nothing"
				? `${name} ${manifest.version}  ${short(manifest.sha256)}  変更なし`
				: `${name} ${manifest.version}  ${short(previous?.sha256)} → ${short(manifest.sha256)}`,
		);
		console.log(
			`source  ${relative(root, source)} @ ${manifest.gitSha.slice(0, 8)}${manifest.dirty ? "（コミットしていない変更あり。このままでは Eumenes にコミットできません。コミット済みの分だけなら -- --committed）" : ""}`,
		);
		if (changed === "package")
			console.log(
				`${folder}/${manifest.artifact}  ${(manifest.sizeBytes / 1e6).toFixed(2)} MB\n画面で見るには  bun run dev:apply -- --web`,
			);
	} catch (error) {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
}

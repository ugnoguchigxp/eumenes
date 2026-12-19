import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import type { ProjectFolderHost } from "../../domains/projects";
import type { Config } from "../../infrastructure/config";
import { createNativePathPicker } from "../../infrastructure/native-path-picker";
import { snapshotProjectDirectory } from "./directory";

function overlaps(a: string, b: string) {
	const contains = (left: string, right: string) => {
		const child = relative(left, right);
		return (
			child === "" ||
			(!isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`))
		);
	};
	return contains(a, b) || contains(b, a);
}

function physical(path: string) {
	try {
		return realpathSync(path);
	} catch {
		return resolve(path);
	}
}

function insideGit(root: string) {
	for (
		let parent = dirname(root);
		parent !== dirname(parent);
		parent = dirname(parent)
	)
		if (lstatSync(join(parent, ".git"), { throwIfNoEntry: false })) return true;
	return false;
}

export function projectFolderHost(
	config: Pick<Config, "dbPath" | "env">,
	checkout: string,
): ProjectFolderHost & {
	protect(roots: readonly string[]): void;
} {
	const protectedRoots = [
		checkout,
		...(config.dbPath === ":memory:" ? [] : [dirname(resolve(config.dbPath))]),
		config.env.EUMENES_PROTOTYPE_HOME,
		config.env.EUMENES_WORKS_DIR,
	]
		.filter((value): value is string => !!value)
		.map(physical);
	function identify(path: string) {
		const root = realpathSync(path);
		const status = lstatSync(root, { bigint: true });
		if (
			!status.isDirectory() ||
			protectedRoots.some((entry) => overlaps(entry, root))
		)
			throw new Error("project_folder_invalid");
		const gitDirectory = lstatSync(join(root, ".git"), {
			bigint: true,
			throwIfNoEntry: false,
		});
		if (gitDirectory ? !gitDirectory.isDirectory() : insideGit(root))
			throw new Error("project_folder_invalid");
		return {
			root,
			name: basename(root).slice(0, 120),
			identity: gitDirectory
				? `${status.dev}:${status.ino}:${gitDirectory.dev}:${gitDirectory.ino}`
				: `directory:${status.dev}:${status.ino}`,
		};
	}
	return {
		snapshotDirectory: snapshotProjectDirectory,
		choose: createNativePathPicker(
			"folder",
			"プロジェクトの作業フォルダーを選んでください",
		),
		protect(roots) {
			protectedRoots.push(...roots.map(physical));
		},
		inspect(path) {
			try {
				if (!isAbsolute(path)) throw new Error("project_folder_invalid");
				const folder = identify(path);
				if (folder.identity.startsWith("directory:")) return folder;
				// Run Git with an empty environment apart from its executable search path.
				const top = execFileSync(
					"git",
					[
						"--no-optional-locks",
						"-c",
						"core.fsmonitor=false",
						"-C",
						folder.root,
						"rev-parse",
						"--show-toplevel",
						"--verify",
						"HEAD^{commit}",
					],
					{
						encoding: "utf8",
						stdio: ["ignore", "pipe", "ignore"],
						timeout: 2000,
						env: {
							PATH: process.env.PATH,
							GIT_CONFIG_NOSYSTEM: "1",
							GIT_CONFIG_GLOBAL: "/dev/null",
						},
					},
				)
					.trimEnd()
					.split("\n");
				if (
					top.length !== 2 ||
					top[0] !== folder.root ||
					!/^[a-f0-9]{40,64}$/.test(top[1]!)
				)
					throw new Error("project_folder_invalid");
				return folder;
			} catch {
				throw new Error("project_folder_invalid");
			}
		},
		current(folder) {
			try {
				const entry = identify(folder.root);
				return entry.root === folder.root && entry.identity === folder.identity;
			} catch {
				return false;
			}
		},
	};
}

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const directory = new URL("../bundles/", import.meta.url);
/** The apps on Eumenes keep their bundle in their own directory (`apps/<app>/<app>.bundle.json`). */
const appsDirectory = new URL("../../../../apps/", import.meta.url);

function bundlePaths(): { name: string; url: URL }[] {
	const own = readdirSync(fileURLToPath(directory))
		.filter((name) => name.endsWith(".bundle.json"))
		.map((name) => ({ name, url: new URL(name, directory) }));
	const apps = readdirSync(fileURLToPath(appsDirectory), {
		withFileTypes: true,
	})
		.filter((entry) => entry.isDirectory())
		.flatMap((entry) => {
			const dir = new URL(`${entry.name}/`, appsDirectory);
			return readdirSync(fileURLToPath(dir))
				.filter((name) => name.endsWith(".bundle.json"))
				.map((name) => ({ name, url: new URL(name, dir) }));
		});
	return [...own, ...apps];
}

/** The reviewed bundles shipped in the repository (the host's and the apps'), as parsed JSON in file-name order. */
export function bundleFiles(): { name: string; raw: unknown }[] {
	return bundlePaths()
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
		.flatMap(({ name, url }) => {
			try {
				return [{ name, raw: JSON.parse(readFileSync(url, "utf8")) }];
			} catch {
				return [{ name, raw: null }];
			}
		});
}

/**
 * A suspended bundle kept beside the shipped ones (`<name>.bundle.dormant.json`): never seeded, so its
 * toolchain is offered nowhere. Only the fixtures of the suspended implementation register it explicitly.
 */
/** @public */
export function dormantBundleFile(name: string): unknown {
	return JSON.parse(
		readFileSync(new URL(`${name}.bundle.dormant.json`, directory), "utf8"),
	);
}

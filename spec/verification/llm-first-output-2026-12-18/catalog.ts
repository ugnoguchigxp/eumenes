/** Offline candidate only. Never import into the application. */
import assert from "node:assert/strict";

type Screen = { id: string; title: string; label: string; toolchainId?: string };
const columns = ["id", "title", "label", "toolchainId"] as const;

export function project(screens: readonly Screen[] | undefined) {
	if (!screens || screens.length < 4) return screens;
	const table = {
		columns,
		rows: screens.map((s) => columns.map((key) => s[key] ?? null)),
	};
	const original = JSON.stringify(screens);
	const encoded = JSON.stringify(table);
	const decoded = JSON.parse(encoded);
	assert.deepEqual(decoded.columns, columns);
	const restored = decoded.rows.map((row: (string | null)[]) => {
		assert.equal(row.length, columns.length);
		return Object.fromEntries(columns.flatMap((key, i) =>
			row[i] === null ? [] : [[key, row[i]]],
		));
	});
	assert.deepEqual(restored, JSON.parse(original));
	assert(Buffer.byteLength(encoded) < Buffer.byteLength(original));
	return table;
}

if (import.meta.main) {
	for (const n of [0, 1, 2, 3, 4, 5, 12, 40]) {
		for (const mode of ["all", "some", "none"]) {
			const screens = Array.from({ length: n }, (_, i) => ({
				id: "sample-" + i,
				title: "同名の画面",
				label: i % 2 ? "同名の画面" : '表示名\n"</例>🙂',
				...(mode === "all" || (mode === "some" && i % 2)
					? { toolchainId: "fixture-" + i }
					: {}),
			}));
			const before = JSON.stringify(project(screens));
			assert.equal(Array.isArray(project(screens)), n < 4);
			if (n) {
				screens[0]!.label = "訂正後";
				assert.notEqual(JSON.stringify(project(screens)), before);
				assert(!JSON.stringify(project(screens.slice(1))).includes("訂正後"));
			}
		}
	}
	console.log("24 cases passed");
}

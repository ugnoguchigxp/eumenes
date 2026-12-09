import { summarizePersonModelPilot } from "../api/domains/person-model";

const files = process.argv.slice(2);
if (files.length !== 9) {
	console.error(
		"使い方: bun scripts/person-model-pilot.ts <8件の集計用JSON> <本人の判断が分かれた共通場面のJSON>",
	);
	process.exit(2);
}
try {
	const reports = await Promise.all(files.map((path) => Bun.file(path).json()));
	const differingCases = reports.pop();
	console.log(
		JSON.stringify(summarizePersonModelPilot(reports, differingCases), null, 2),
	);
} catch {
	console.error("人物モデルの集計結果を照合できませんでした。");
	process.exitCode = 1;
}

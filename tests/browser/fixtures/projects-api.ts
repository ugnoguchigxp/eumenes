import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
	fixture,
	reply,
	change,
} from "../../../api/application/projects/consultation.fixture";
const root = mkdtempSync(join(tmpdir(), "eumenes-browser-projects-"));
const f = await fixture(root);
f.pending.resolve();
f.answers.push(
	() => ({
		...reply("期間の解除を確認する案と、並び順を変える案があります。"),
		options: [
			{ text: "期間の解除を確認", conditions: [] },
			{ text: "並び順を変える", conditions: [] },
		],
		kind: "propose",
		recommended: 1,
	}),
	(d) => ({ ...change(d, "save"), optionRefs: [d.sources[0]!.ref] }),
	(d) => ({ ...reply("採用した要望を開きます。"), show: d.goal!.ref }),
	(d) => change(d, "plan"),
	(d) => change(d, "approve"),
);
try {
	for await (const line of createInterface({ input: process.stdin })) {
		const { seq, path, body, method } = JSON.parse(line);
		const response = await f.app.request(path, {
			method,
			headers: {
				Authorization: "Bearer fixture-access",
				"Content-Type": "application/json",
			},
			body: body ?? undefined,
		});
		const data = await response.json();
		if (path === "/api/runs" && response.status === 202 && data.projectIntake)
			await f.wait(data.id);
		console.log(
			"fixture:" + JSON.stringify({ seq, status: response.status, data }),
		);
	}
} finally {
	await f.close();
	rmSync(root, { recursive: true, force: true });
}

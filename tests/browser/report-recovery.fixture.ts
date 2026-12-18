import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createConversationService } from "../../api/domains/conversation";
import { commitReportInTransaction } from "../../api/domains/dialogue";
import { migrations } from "../../api/application/migrations";
import { openStore } from "../../api/infrastructure/sqlite";

const dir = realpathSync(process.argv[2] ?? "");
const filename = join(dir, "test.sqlite3");
if (
	dirname(dir) !== realpathSync(tmpdir()) ||
	!basename(dir).startsWith("eumenes-report-") ||
	existsSync(filename)
)
	throw new Error("expected a fresh report fixture directory");
const store = openStore(filename, migrations);
try {
	const conversation = createConversationService(store);
	await store.write((db) => {
		const id = "agency:scope:report:one";
		conversation.appendInTransaction(db, {
			id,
			conversationId: "main",
			role: "assistant",
			text: "今日は晴れです。明日は雨です。",
			createdAt: new Date().toISOString(),
			runId: null,
		});
		commitReportInTransaction(
			db,
			{
				conversationId: "main",
				scope: "scope",
				ref: { requestId: "a3", resultRef: "note:n7", resultRevision: "5" },
			},
			id,
		);
	});
} finally {
	await store.close();
}

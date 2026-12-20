import { CONVERSATION_DEFAULT_PRINCIPAL as owner } from "../../../domains/conversation";
import {
	projectLists,
	taskReferenceOf,
	type ProjectView,
} from "../../../domains/projects/contracts";
import { change, type fixture } from "../consultation.fixture";
type Trial = Awaited<ReturnType<typeof fixture>>;
export { owner };

export async function seedOld(f: Trial, count: number, name: string) {
	const ids = [];
	for (let i = 0; i < count; i++) {
		const id = crypto.randomUUID();
		const folder = await f.projects.folders.register(owner, {
			root: "/prior/" + i,
			name: "過去の作業先" + i,
		});
		await f.projects.stage(owner, {
			requestId: id,
			conversationId: "past-" + i,
			text: name + "のカンバン",
		});
		const m = await f.projects.settleProject(owner, id, {
			title: name + "カンバン 旧店" + i,
			folderId: folder.id,
		});
		ids.push(m.projectId);
	}
	return ids;
}
export async function show(
	f: Trial,
	folderId: string | null,
	pid?: string,
	document = false,
) {
	const detail = pid ? f.projects.detail(owner, pid) : null;
	const r = detail?.requests[0];
	const listed = projectLists(
		f.projects.workspace(owner),
		folderId,
		pid ?? null,
	);
	const view: ProjectView = document
		? { kind: "document", target: "plan-" + r?.versionId, state: "current" }
		: {
				kind: "workspace",
				folderId,
				project:
					r && detail
						? {
								id: detail.project.id,
								updatedAt: detail.project.updatedAt,
								requestId: r.id,
								versionId: r.versionId,
								contactGeneration: r.contactGeneration,
							}
						: null,
				query: "",
				history: null,
				requirements: listed.visibleRequirements.map((x) => x.requestId),
				tasks: listed.visibleTasks.map(taskReferenceOf),
			};
	const sessionId = crypto.randomUUID();
	const receipt = f.projects.screens.issue(owner, {
		sessionId,
		generation: 1,
		conversationId: "main",
		view,
	});
	Object.assign(f.screen, {
		...receipt,
		sessionId,
		sequence: 1,
		observedAt: new Date().toISOString(),
		artifactRevisionId: document
			? "artifact:projects.document@2"
			: "artifact:projects.workspace@3",
		selection: "selected",
	});
	const response = await f.request("/api/conversations/main/screen", "PUT", {
		screen: f.screen,
	});
	if (!response.ok) throw Error("screen_not_ready");
}
export const trialFolders = {
	inspect(root: string) {
		return {
			name: root.slice(root.lastIndexOf("/") + 1),
			root,
			identity: "trial-" + root,
		};
	},
	current() {
		return true;
	},
};

export async function prepareConsent(
	f: Trial,
	folderId: string,
	document: boolean,
) {
	await show(f, folderId);
	f.pending.resolve();
	const text =
		"写真館の証明写真受付。受付用のカンバンで、撮影ブースが空いたら次の人を呼べるようにする。";
	const run = await f.send(
		text + "選択中の作業先に保存して計画を提示してください。",
		(d) => ({ ...change(d, "plan"), folderRef: folderId, excerpts: [text] }),
	);
	const p = f.projects.list(owner)[0];
	const request = p && f.projects.detail(owner, p.id)?.requests[0];
	if (
		run.status !== "completed" ||
		!p ||
		!request?.presentationId ||
		!request.versionId ||
		f.accepted.length
	)
		throw Error("trial_setup_failed");
	await f.host.readDisplay(f.conversation.get("main"));
	await show(f, folderId, p.id, document);
	return p.id;
}

import { createKakudoPlans, type PlanArtifacts } from "../../domains/kakudo";
import { scratchUri, type ScratchStore } from "../../domains/scratch";
import { getLogger } from "../../infrastructure/logger";
import { createKakudoAdapter } from "./adapter";
import { openKakudoClient } from "./mcp-client";

const log = getLogger("kakudo");

function scratchArtifacts(scratch: ScratchStore): PlanArtifacts {
	return {
		async put({ id, conversationId, kind, text }) {
			await scratch.put({
				id,
				conversationId,
				name: kind === "detail" ? "kakudo-test-plan.json" : "pytest-args.txt",
				mime: kind === "detail" ? "application/json" : "text/plain",
				data: new TextEncoder().encode(text),
				origin: "written",
				maker: "kakudo",
			});
		},
		link: (id, conversationId) =>
			scratch.get(id)?.conversationId === conversationId
				? scratchUri(id)
				: undefined,
		forget: (id, conversationId) => scratch.forgetWritten(id, conversationId),
	};
}

export async function createKakudoHost(
	deps: Pick<
		Parameters<typeof createKakudoPlans>[0],
		"store" | "queue" | "authorizeStart" | "answerText"
	> & {
		configPath?: string;
		scratch?: ScratchStore;
	},
) {
	const connection = deps.configPath
		? await openKakudoClient(deps.configPath).catch(() => {
				log.warn("kakudo.config_failed", { reason: "kakudo_config_invalid" });
				return undefined;
			})
		: undefined;
	const plans = createKakudoPlans({
		store: deps.store,
		queue: deps.queue,
		authorizeStart: deps.authorizeStart,
		answerText: deps.answerText,
		client: connection?.port,
		artifacts: deps.scratch && scratchArtifacts(deps.scratch),
	});
	return {
		configured: !!connection,
		adapter: createKakudoAdapter(plans.task, connection?.port),
		recover: plans.recover,
		start: () => connection?.start(),
		async close() {
			await plans.close();
			await connection?.close();
		},
	};
}

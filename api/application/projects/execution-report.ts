import type { Database } from "bun:sqlite";
import {
	projectSupervision as ledger,
	projectTaskTerminal,
	projectRepairScope,
	projectTaskStatus,
	projectVerifiedChecks,
	type ProjectRunRef,
	type ProjectTaskRef,
} from "../../domains/development-supervision";
import type { Projects } from "../../domains/projects";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { TaskRuntime } from "./execution";

type Material = NonNullable<ReturnType<Projects["workflow"]["material"]>>;
export function projectReporter({
	store,
	projects,
	runtime,
	now = Date.now,
}: {
	store: SqliteStore;
	projects(): Projects;
	runtime: TaskRuntime;
	now?: () => number;
}) {
	const workflow = () => projects().workflow;
	function repairInTransaction(
		db: Database,
		run: ProjectRunRef,
		material: Material,
		tasks: ProjectTaskRef[],
	) {
		if (run.deadline <= now()) return false;
		const flow = workflow();
		const plan = material.version.payload;
		if (!plan.delegations.length) return false;
		const approved = new Set(
			flow.approvedDelegationsInTransaction(
				db,
				material.request,
				run.versionId,
			),
		);
		for (const t of tasks.filter(({ state }) => state === "failed")) {
			const item = plan.tasks.find(({ id }) => id === t.itemId);
			if (item?.mode !== "verify") continue;
			const finding = flow
				.evidenceInTransaction(db, run.projectId, t.executionId)
				.find(
					(proof) =>
						proof.kind === "check" &&
						proof.passed === false &&
						typeof proof.exitCode === "number" &&
						!!proof.check &&
						item.checks?.some(
							(args) =>
								JSON.stringify(args) === JSON.stringify(proof.check?.args),
						) &&
						runtime.current(t, item, proof),
				);
			if (!finding) continue;
			for (const delegation of plan.delegations.filter(
				({ id, expiresAt }) => approved.has(id) && expiresAt > now(),
			)) {
				const scope = projectRepairScope(tasks, plan.tasks, item, delegation);
				if (!scope) continue;
				const editExecutionId = crypto.randomUUID();
				const findingKey = JSON.stringify([
					scope.edit.itemId,
					t.itemId,
					finding.check?.args,
					finding.inputDigest,
					finding.exitCode,
				]);
				if (
					!flow.reserveRepairInTransaction(db, run, delegation, {
						findingKey,
						editExecutionId,
						priorEditExecutionId: scope.edit.executionId,
						checkExecutionId: t.executionId,
						checkRef: finding.ref,
					})
				)
					continue;
				for (const task of [scope.edit, ...scope.recheck]) {
					const executionId =
						task.id === scope.edit.id ? editExecutionId : crypto.randomUUID();
					if (
						!ledger.update(
							db,
							task,
							{
								state: "queued",
								seq: -1,
								executionId,
							},
							now(),
						)
					)
						throw new Error("project_repair_transition_conflict");
					flow.linkRepairExecution(
						db,
						run.projectId,
						editExecutionId,
						executionId,
					);
				}
				return true;
			}
		}
		return false;
	}
	return async function report(run: ProjectRunRef) {
		let stoppedSession: string | undefined;
		const settle = () =>
			store.write((db) => {
				const current = ledger.byId(db, run.id);
				const tasks = ledger.tasks(db, run.id);
				if (!current || current.settled || !tasks.every(projectTaskTerminal))
					return false;
				const material = workflow().material(db, run);
				if (
					material &&
					!current.revoked &&
					repairInTransaction(db, current, material, tasks)
				)
					return false;
				const ref = material?.version.payload.preparation?.sessionRef;
				if (ref && ref !== stoppedSession) return ref;
				if (material && current.revoked) {
					workflow().finishInTransaction(db, run, {
						complete: false,
						body: "開発作業の停止を確認しました。計画と確認済みの記録は案件から参照できます。",
					});
				} else if (material) {
					const plan = material.version.payload;
					const evidence = tasks.filter((t) => {
						const item = plan.tasks.find((entry) => entry.id === t.itemId);
						return (
							t.state === "finished" &&
							item?.mode === "verify" &&
							projectVerifiedChecks(
								item,
								workflow()
									.evidenceInTransaction(db, run.projectId, t.executionId)
									.filter((evidence) => runtime.current(t, item, evidence)),
							)
						);
					});
					const checked = new Set(
						evidence.flatMap(
							(t) =>
								plan.tasks.find((item) => item.id === t.itemId)?.conditions ??
								[],
						),
					);
					const confirmation = new Set(
						plan.conditions
							.filter(
								({ id, verification }) =>
									verification !== "external" && checked.has(id),
							)
							.map(({ id }) => id),
					);
					const missing = plan.conditions.filter(
						({ id }) => !confirmation.has(id),
					);
					const complete =
						missing.every(({ mandatory }) => mandatory === false) &&
						tasks.every((t) => t.state === "finished");
					const changed = new Set(
						tasks.flatMap((task) => {
							const item = plan.tasks.find(({ id }) => id === task.itemId);
							if (item?.mode !== "edit") return [];
							const paths = workflow()
								.evidenceInTransaction(db, run.projectId, task.executionId)
								.filter(({ kind }) => kind === "edit")
								.map(({ path }) => path);
							return item.writablePaths.filter((path) => {
								const name = path.replace(/^\.\//u, "");
								return paths.some(
									(observed) =>
										observed === name || observed?.endsWith(`/${name}`),
								);
							});
						}),
					);
					const checks = evidence
						.flatMap(
							(task) =>
								plan.tasks.find(({ id }) => id === task.itemId)?.checks ?? [],
						)
						.map((args) => `- 合格 Bun ${args.join(" ")}`);
					const lines = [
						complete
							? "計画の必須条件を検証しました。"
							: "確認が残っている作業があります。",
						...tasks.map(
							(task) =>
								`- ${plan.tasks.find((item) => item.id === task.itemId)?.label ?? task.itemId} · ${projectTaskStatus[task.state]}`,
						),
						...missing.map(
							({ text, mandatory, verification }) =>
								`- ${mandatory === false ? "任意" : "必須"}の未確認条件 ${text}${verification === "external" ? "（別経路での検証が必要）" : ""}`,
						),
						...Array.from(changed, (path) => `- 変更 ${path}`),
						...checks,
						...workflow()
							.automaticAnswersInTransaction(db, run.projectId, run.requestId)
							.map(
								({ answer, conditionId }) =>
									`- ${conditionId} に基づく回答: ${answer}`,
							),
						"環境への反映は計画とは別の操作です。",
					];
					workflow().finishInTransaction(db, run, {
						complete,
						changed: [...changed],
						conditions: plan.conditions.map(({ id, verification }) => ({
							conditionId: id,
							confirmed: confirmation.has(id),
							proof:
								verification === "external"
									? []
									: tasks.flatMap((t) => {
											const item = plan.tasks.find(
												(entry) => entry.id === t.itemId,
											);
											if (
												item?.mode !== "verify" ||
												!item.conditions.includes(id) ||
												!["finished", "failed"].includes(t.state)
											)
												return [];
											return workflow()
												.evidenceInTransaction(db, run.projectId, t.executionId)
												.flatMap((e) =>
													e.kind === "check" &&
													typeof e.passed === "boolean" &&
													typeof e.exitCode === "number" &&
													e.check &&
													item.checks?.some(
														(args) =>
															JSON.stringify(args) ===
															JSON.stringify(e.check?.args),
													) &&
													runtime.current(t, item, e)
														? [
																{
																	ref: e.ref,
																	targetRevision: e.targetRevision,
																	executionId: t.executionId,
																	passed: e.passed,
																	exitCode: e.exitCode,
																},
															]
														: [],
												);
										}),
						})),
						body: lines.join("\n"),
					});
				}
				ledger.settle(db, run.id);
				return false;
			});
		const ref = await settle();
		if (ref && (await runtime.closePlan?.(ref))) {
			stoppedSession = ref;
			await settle();
		}
	};
}

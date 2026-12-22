import { useQuery } from "@tanstack/react-query";
import type { EumenesClient } from "../../../../client";
import { queryRoots } from "../../queryKeys";

export function PreparationActivity({
	client,
	intakeId,
}: {
	client: EumenesClient;
	intakeId: string;
}) {
	const status = useQuery({
		queryKey: [
			queryRoots.dialogue,
			client.identity,
			"project-preparation",
			intakeId,
		],
		queryFn: ({ signal }) => client.projectIntake(intakeId, signal),
		refetchInterval: (query) => {
			const progress = query.state.data?.progress;
			return progress && ["queued", "running"].includes(progress.status)
				? 1500
				: false;
		},
		retry: false,
	});
	return status.data?.progressText ? (
		<output className="agency-thought">{status.data.progressText}</output>
	) : null;
}

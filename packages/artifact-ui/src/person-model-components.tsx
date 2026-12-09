import {
	PersonModelWorkspace,
	type PersonModelWorkspaceData,
} from "@eumenes/design-system";
import { useAction } from "./action";
import type { ArtifactRequest } from "./contracts";

export type PersonModelWorkspaceResource = PersonModelWorkspaceData & {
	kind: "person-model-workspace";
	revision: number;
};

export function PersonModelWorkspaceView({
	request,
}: {
	request: ArtifactRequest;
}) {
	const action = useAction(request);
	if (action.resource?.kind !== "person-model-workspace") return null;
	return (
		<PersonModelWorkspace
			data={action.resource}
			act={(name, values) => action.send(`person-model-${name}`, values)}
			pending={action.pending}
			message={action.message}
		/>
	);
}

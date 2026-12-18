import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { EumenesClient } from "../../../../../client";
import { queryRoots } from "../../../queryKeys";

type ArchiveClient = Pick<EumenesClient, "archiveTimerNotifications">;

export function useNotificationArchive(client: ArchiveClient) {
	const cache = useQueryClient();
	const running = useRef(false);
	const [clearing, setClearing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const clear = async () => {
		if (running.current) return;
		running.current = true;
		setClearing(true);
		setError(null);
		try {
			try {
				await client.archiveTimerNotifications();
			} finally {
				await cache.invalidateQueries({
					queryKey: [queryRoots.timers, "notifications"],
				});
			}
		} catch {
			setError("通知履歴をクリアできませんでした。もう一度試してください。");
		} finally {
			running.current = false;
			setClearing(false);
		}
	};
	return { clearing, error, clear };
}

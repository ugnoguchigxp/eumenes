import { createRoot } from "react-dom/client";
import { AgendaActivity } from "../../../web/src/domains/dialogue/AgendaActivity";
import type { EumenesClient } from "../../../client";

type Snapshot = {
	agenda: Awaited<ReturnType<EumenesClient["agencyStatus"]>>["agenda"];
	lines: string[];
};
const root = createRoot(document.getElementById("root")!);
window.addEventListener("agenda-state", (event) => {
	const { agenda, lines } = (event as CustomEvent<Snapshot>).detail;
	root.render(
		<>
			<AgendaActivity agenda={agenda} />
			{lines.map((text, index) => (
				<article key={index}>{text}</article>
			))}
		</>,
	);
});

import { serve } from "@eumenes/backdrops/parts/making";
import { weave, type Cloth, type Woven } from "./weave";

serve<Cloth, Woven>((cloth) => {
	const made = weave(cloth);
	return {
		made,
		memory: [made.from, made.on, made.index].map(({ buffer }) => buffer),
	};
});

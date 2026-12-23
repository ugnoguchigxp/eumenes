/**
 * What takes long to make and much room to keep: made when first asked for, the same for all who ask, and
 * let go once nobody has asked for it or held it for `after` milliseconds. Whoever still has it may use it on;
 * the next to ask has it made anew.
 */
export function createLease<T>(make: () => Promise<T>, after: number) {
	let made: Promise<T> | undefined;
	let holders = 0;
	let going: ReturnType<typeof setTimeout> | undefined;
	const rest = () => {
		clearTimeout(going);
		if (holders) return;
		going = setTimeout(() => {
			made = undefined;
		}, after);
	};
	return {
		get(): Promise<T> {
			clearTimeout(going);
			if (made) {
				void made.then(rest, () => {});
				return made;
			}
			const mine = make();
			made = mine;
			mine.then(rest, () => {
				if (made === mine) made = undefined;
			});
			return mine;
		},
		/** Keeps it until the function that this returns is called. */
		hold() {
			clearTimeout(going);
			holders++;
			let held = true;
			return () => {
				if (!held) return;
				held = false;
				holders--;
				rest();
			};
		},
	};
}

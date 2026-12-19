type AsyncMethod = (...args: never[]) => Promise<unknown>;

/** Keep optional API groups on the same flat client, loading each on its first call. */
export function deferredClient<T extends Record<string, AsyncMethod>>(
	load: () => Promise<T>,
	methods: { [K in keyof T]: true },
): T {
	let pending: Promise<T> | undefined;
	const ready = () =>
		(pending ??= load().catch((error: unknown) => {
			pending = undefined;
			throw error;
		}));
	return Object.fromEntries(
		Object.keys(methods).map((name) => [
			name,
			(...args: never[]) => ready().then((client) => client[name]!(...args)),
		]),
	) as T;
}

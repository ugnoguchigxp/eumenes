/** What scripts/web-build-files.ts makes of an import that names a file and not a module. */
declare module "*?worker" {
	const Thread: new (options?: WorkerOptions) => Worker;
	export default Thread;
}
declare module "*?worker&url" {
	const address: string;
	export default address;
}
declare module "*?url" {
	const address: string;
	export default address;
}

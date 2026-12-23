/**
 * What a thread took long to work out, kept by the browser from one visit to the next. It is kept for the
 * very script that made it: once that is changed in any way, all is made anew, and what the old one made goes.
 * Where the browser keeps nothing, or has no room, everything is made each time.
 */
const all = "eumenes-backdrops";

/** The number a text comes to: another text comes, but for a chance of one in 2^53, to another. */
export function digest(text: string) {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a =
		Math.imul(a ^ (a >>> 16), 2246822507) ^
		Math.imul(b ^ (b >>> 13), 3266489909);
	b =
		Math.imul(b ^ (b >>> 16), 2246822507) ^
		Math.imul(a ^ (a >>> 13), 3266489909);
	return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const through = (
	{ body }: Response,
	stream: CompressionStream | DecompressionStream,
) => new Response(body!.pipeThrough(stream));

/** The place for what this thread's script makes, once the places of its earlier versions are gone. */
async function placeOf(name: string) {
	const script = await fetch(globalThis.location.href);
	if (!script.ok) throw new Error("The thread's own script cannot be read");
	const own = `${all}/${name}/${digest(await script.text())}`;
	for (const other of await caches.keys())
		if (other.startsWith(`${all}/${name}/`) && other !== own)
			await caches.delete(other);
	return caches.open(own);
}

/** For the thread that makes `name`: gives the numbers kept under `key`, or has them made and keeps them. */
export function keeping(name: string) {
	let place: Promise<Cache | undefined> | undefined;
	return async (
		key: string,
		/** How many bytes they are: fewer were not kept whole. */
		bytes: number,
		make: () => ArrayBufferView<ArrayBuffer>,
	): Promise<ArrayBuffer> => {
		place ??= placeOf(name).catch(() => undefined);
		const at = `/${all}/${name}/${encodeURIComponent(key)}`;
		const kept = await place;
		const found = await kept
			?.match(at)
			.then(
				(answer) => answer && through(answer, new DecompressionStream("gzip")),
			)
			.then((whole) => whole?.arrayBuffer())
			.catch(() => undefined);
		if (found?.byteLength === bytes) return found;
		const made = make();
		// Before it is handed on: the thread is ended with its last answer.
		await kept
			?.put(at, through(new Response(made), new CompressionStream("gzip")))
			.catch(() => {});
		return made.buffer;
	};
}

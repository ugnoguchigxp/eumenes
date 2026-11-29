import { speechSegments } from "../../delivery";

/** VOICEVOX fails on clauses with no phoneme (e.g. "。", "…", "！？"). */
const speakable = (text: string) => /[\p{L}\p{N}]/u.test(text);

const MAX_CLAUSE = 240;

/** Splits a finished clause at Japanese/English boundaries; each part is routed on its own. */
const parts = (clause: string) =>
	speechSegments(clause)
		.map((s) => s.text)
		.filter(speakable);

/** Incremental speech clauses, independent of provider token boundaries. */
export class SpeechSentences {
	private buffer = "";
	private prefix = "";
	private consumed = 0;
	private committed = 0;
	/** Text rendering may rewrite only the suffix that has never left the buffer. */
	constructor(private readonly allowBufferedRewrite = false) {}
	append(prefix: string, final = false): string[] {
		if (!prefix.startsWith(this.prefix)) {
			if (
				!this.allowBufferedRewrite ||
				!prefix.startsWith(this.prefix.slice(0, this.committed))
			)
				throw new Error("speech_stream_diverged");
			this.consumed = this.committed;
			this.buffer = prefix.slice(this.consumed);
		} else this.buffer += prefix.slice(this.prefix.length);
		if (prefix.length > 65536) throw new Error("speech_source_too_large");
		this.prefix = prefix;
		const chunks: string[] = [];
		for (;;) {
			let boundary = 0;
			for (let i = 0; i < Math.min(this.buffer.length, MAX_CLAUSE); i++) {
				const char = this.buffer[i] ?? "";
				if (!/[。！？、!?.,;\n]/.test(char)) continue;
				const before = this.buffer.slice(0, i + 1);
				if (/[.,]/.test(char)) {
					if (/(?:https?:\/\/|www\.)\S*$/.test(before)) continue;
					if (i === this.buffer.length - 1 && !final) break;
					if (
						/\d/.test(this.buffer[i - 1] ?? "") &&
						/\d/.test(this.buffer[i + 1] ?? "")
					)
						continue;
				}
				boundary = i + 1;
				break;
			}
			if (!boundary && this.buffer.length >= MAX_CLAUSE) {
				boundary = MAX_CLAUSE;
				while (
					boundary > 120 &&
					/[a-zA-Z0-9]/.test(this.buffer[boundary - 1] ?? "") &&
					/[a-zA-Z0-9]/.test(this.buffer[boundary] ?? "")
				)
					boundary--;
				// Never cut between the two halves of an emoji or other non-BMP character.
				if (/[\uD800-\uDBFF]/.test(this.buffer[boundary - 1] ?? "")) boundary--;
			}
			if (!boundary) {
				if (final) chunks.push(...parts(this.buffer.trim()));
				if (final) {
					this.consumed += this.buffer.length;
					this.committed =
						this.consumed - (this.prefix.match(/\s*$/)?.[0].length ?? 0);
					this.buffer = "";
				}
				return chunks;
			}
			const chunk = this.buffer.slice(0, boundary).trim();
			this.buffer = this.buffer.slice(boundary);
			this.consumed += boundary;
			const emitted = parts(chunk);
			if (emitted.length)
				this.committed =
					this.consumed -
					(this.prefix.slice(0, this.consumed).match(/\s*$/)?.[0].length ?? 0);
			chunks.push(...emitted);
		}
	}
}

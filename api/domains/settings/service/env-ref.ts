import { googleCloudTts } from "../contracts/google-cloud-tts";

/** Official API hosts a provider key may be sent to; any other host needs an explicit allowlist. */
export const providerKeyHosts: Record<string, (host: string) => boolean> = {
	OPENAI_API_KEY: (h) => h === "api.openai.com",
	// The name this installation defines its OpenAI key under.
	OPEN_AI_API_KEY: (h) => h === "api.openai.com",
	ANTHROPIC_API_KEY: (h) => h === "api.anthropic.com",
	GEMINI_API_KEY: (h) => h === "generativelanguage.googleapis.com",
	GOOGLE_API_KEY: (h) => h === "generativelanguage.googleapis.com",
	[googleCloudTts.envRef]: (h) =>
		h === new URL(googleCloudTts.baseUrl).hostname,
	AZURE_OPENAI_API_KEY: (h) =>
		/^[a-z0-9][a-z0-9-]{0,62}\.openai\.azure\.com$/.test(h),
	GROQ_API_KEY: (h) => h === "api.groq.com",
	MISTRAL_API_KEY: (h) => h === "api.mistral.ai",
	DEEPSEEK_API_KEY: (h) => h === "api.deepseek.com",
};
/**
 * The provider key in the environment for a connection's host (`OPENAI_API_KEY` for api.openai.com), used when the
 * connection has neither a saved key nor an env ref, and only over https. The first set variable whose host rule matches wins.
 */
export function providerEnvKey(
	baseUrl: string,
	env: Record<string, string | undefined>,
): string | null {
	let url: URL;
	try {
		url = new URL(baseUrl);
	} catch {
		return null;
	}
	// The fallback key only ever goes over TLS.
	if (url.protocol !== "https:") return null;
	const host = url.hostname;
	for (const [name, matches] of Object.entries(providerKeyHosts))
		if (matches(host) && env[name]?.trim()) return env[name]!.trim();
	return null;
}
/** A connection may only name an environment variable meant for cloud credentials, bound to its host. */
export function isAllowedEnvRef(
	name: string,
	allowlist: readonly string[],
	baseUrl: string,
): boolean {
	if (name === googleCloudTts.envRef) return baseUrl === googleCloudTts.baseUrl;
	if (name.startsWith("EUMENES_CLOUD_") || allowlist.includes(name))
		return true;
	const hostRule = Object.hasOwn(providerKeyHosts, name)
		? providerKeyHosts[name]
		: undefined;
	if (!hostRule) return false;
	try {
		return hostRule(new URL(baseUrl).hostname);
	} catch {
		return false;
	}
}

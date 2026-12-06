import artifact from "./.s11tnext/catalog.json";
import { createAppCatalog } from "./.s11tnext/catalog.generated";

/** The apps' authored instructions, compiled apart from the host's (`apps/s11tnext.config.toml`). */
export const appContext = createAppCatalog(artifact).bindText({
	instructionLocale: "ja-JP",
	fallbackLocales: [],
	trailingNewline: false,
}).p;

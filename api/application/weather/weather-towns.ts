import { z } from "zod";

const municipalityCode = z.string().regex(/^\d{5}$/);
const snapshot = z.object({
	version: z.iso.date(),
	sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
	sourceRows: z.number().int().min(500_000).max(1_500_000),
	municipalities: z.record(
		municipalityCode,
		z.tuple([z.string().min(1), z.string().min(1)]),
	),
	towns: z
		.array(z.tuple([z.string().min(1), municipalityCode]))
		.min(100_000)
		.max(500_000),
});

// Match common variations of the joining kana. Keep all matches, including collisions.
const townKey = (town: string) =>
	town
		.normalize("NFKC")
		.replace(/\s+/g, "")
		.replace(/[ヶケヵカがガか]/g, "ケ");

type Municipality = { code: string; prefecture: string; city: string };

export function parseWeatherTowns(raw: unknown) {
	const { towns, municipalities, version } = snapshot.parse(raw);
	const index = new Map<string, Set<string>>();
	for (const [name, code] of towns) {
		if (!municipalities[code])
			throw new Error("weather_town_municipality_missing");
		const key = townKey(name);
		let codes = index.get(key);
		if (!codes) index.set(key, (codes = new Set()));
		codes.add(code);
	}
	return {
		version,
		resolve(town: string, prefecture?: string): Municipality[] {
			return [...(index.get(townKey(town)) ?? [])].flatMap((code) => {
				const [pref, city] = municipalities[code]!;
				return !prefecture || pref === prefecture
					? [{ code, prefecture: pref, city }]
					: [];
			});
		},
	};
}

export type WeatherTowns = ReturnType<typeof parseWeatherTowns>;
let bundled: Promise<WeatherTowns> | undefined;
export function loadWeatherTowns() {
	return (bundled ??= Bun.file(
		new URL("./address-registry/towns.json.gz", import.meta.url),
	)
		.arrayBuffer()
		.then((bytes) =>
			parseWeatherTowns(
				JSON.parse(new TextDecoder().decode(Bun.gunzipSync(bytes))),
			),
		));
}

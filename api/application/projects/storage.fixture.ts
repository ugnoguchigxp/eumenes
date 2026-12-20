import { openStore } from "../../infrastructure/sqlite";
import { migrations } from "../migrations";
import { openProjectStorage } from "./storage";

/** Use the same two owners and cutover path as the backend. */
export async function projectStorageFixture(path: string) {
	const main = openStore(path, migrations);
	try {
		const storage = await openProjectStorage(main, path);
		return {
			...storage,
			async close() {
				try {
					await storage.close();
				} finally {
					await main.close();
				}
			},
		};
	} catch (error) {
		await main.close();
		throw error;
	}
}

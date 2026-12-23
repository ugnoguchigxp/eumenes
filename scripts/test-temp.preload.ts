import { afterAll } from "bun:test";
import { useTestTemp } from "./test-temp";

/** bunfig.toml's [test] preload. Runs once, or once for each file when the files run apart. */
afterAll(useTestTemp());

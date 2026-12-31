// The bridge without the rest of the app, for Windows, where a program with windows has no standard input.
import * as path from "node:path";
import { bridge } from "./bridge.ts";

const [data, version] = process.argv.slice(2);
void bridge(data!, path.join(import.meta.dirname, "gate.wasm"), version ?? "0").finally(() => process.exit(0));

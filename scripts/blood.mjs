// Tests the parts written in Blood and makes them into WebAssembly, in blood/built. Blood has no compiler for every
// computer, so this happens in a small Linux box, and needs Docker. Only people who change something in blood/ need it.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const run = (...a) => execFileSync("docker", a, { stdio: "inherit" });
const wasm = (what, to) => `blood build ${what} --target wasm32-unknown-unknown --emit cdylib -o /repo/blood/built/${to}.wasm`;
run("build", "--platform", "linux/amd64", "-t", "filewall-blood", "-f", "blood/Dockerfile", "blood/built");
run("run", "--rm", "--platform", "linux/amd64", "-v", `${resolve(".")}:/repo`, "-w", "/repo/blood", "-v", "filewall-blood-cache:/root/.cache", "filewall-blood", "sh", "-c",
  `blood test && ${wasm("web", "read")} && ${wasm("gate", "gate")} && chmod 644 built/*.wasm`);

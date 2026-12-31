// Electron has switches inside its program that can be set once, before the app is signed. They stand as a row of
// letters behind a mark that is there for finding them: https://www.electronjs.org/docs/latest/tutorial/fuses
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MARK = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"), OFF = 0x30, ON = 0x31;
/** By their place in the row. FileWall must not be of use to other programs as a way to run code under its name. */
export const FUSES = [
  [0, OFF, "run as plain Node"], [1, ON, "encrypt cookies"], [2, OFF, "listen to NODE_OPTIONS"], [3, OFF, "let a debugger in"], [5, ON, "only load the app from its own archive"],
];
/** Sets them in the program itself, and says how many times the row was found: once for each kind of processor in it. */
export function setFuses(program) {
  let found = 0;
  for (let at = program.indexOf(MARK); at >= 0; at = program.indexOf(MARK, at + 1)) {
    const row = at + MARK.length, many = program[row + 1];
    if (program[row] !== 1) throw new Error("Electron keeps its switches in a new way. Look at @electron/fuses before going on.");
    for (const [n, to, what] of FUSES) {
      if (n >= many || ![OFF, ON].includes(program[row + 2 + n])) throw new Error(`This Electron has no switch to ${what} any more.`);
      program[row + 2 + n] = to;
    }
    found++;
  }
  if (!found) throw new Error("There are no switches in this Electron.");
  return found;
}
/** Where the switches are in an app that was just put together. */
export const programOf = (out, platform) => platform === "darwin" ? join(out, "FileWall.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework") : join(out, platform === "win32" ? "FileWall.exe" : "FileWall");
export function fuse(file) { const b = readFileSync(file); setFuses(b); writeFileSync(file, b); }

// Makes the app for the computer you run this on: FileWall.app on a Mac, FileWall.exe on Windows.
// "npm run app -- darwin arm64" makes it for another kind: darwin, win32 or linux, and arm64 or x64.
import { packager } from "@electron/packager";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { fuse, programOf } from "./fuses.mjs";

const { version } = JSON.parse(readFileSync("package.json", "utf8")), [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const [out] = await packager({
  dir: ".", out: "app", name: "FileWall", platform, arch, overwrite: true, asar: true, prune: false, appVersion: version, icon: "scripts/icon", appBundleId: "now.placeright.filewall", appCategoryType: "public.app-category.productivity",
  // What a Mac says when it asks whether the app may look into these places.
  extendInfo: Object.fromEntries(["DocumentsFolder", "DesktopFolder", "DownloadsFolder", "RemovableVolumes", "NetworkVolumes", "FileProviderDomain"].map((k) => [`NS${k}UsageDescription`, "FileWall shows the documents in here, each in its own formatting. They stay where they are."])),
  // What the app and its parts may be used for, where people can find and read it.
  extraResource: ["LICENSE", "NOTICE", "LICENSES.md"].filter((f) => existsSync(f)),
  // Everything the app needs is already bundled, so nothing else goes in.
  ignore: (p) => p !== "" && !/^\/(package\.json$|dist-desktop(\/|$)|sample(\/|$))/.test(p),
});
// This changes the program, so it has to happen before it is signed.
fuse(programOf(out, platform), platform);
if (platform !== process.platform) console.log(`\nDone: ${out}\n${platform === "darwin" ? "It still needs a signature before a Mac will open it. On the Mac, run: codesign --force --deep --sign - FileWall.app\n" : ""}`);
else if (platform === "darwin") {
  // An app has to carry some signature to open on a Mac. This one says "made on this computer".
  const r = spawnSync("codesign", ["--force", "--deep", "--sign", "-", join(out, "FileWall.app")], { stdio: "inherit" });
  if (r.status) process.exit(1);
  console.log(`\nDone: ${join(out, "FileWall.app")}\nDrag it into Applications.\n`);
} else console.log(`\nDone: ${out}\nOpen ${platform === "win32" ? "FileWall.exe" : "FileWall"} in that folder. Keep the folder together.\n`);

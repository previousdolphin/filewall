import type { Kind } from "./types.ts";

const list = (s: string) => s.split(" ");
const KINDS = new Map<string, Kind>();
const add = (kind: Kind, exts: string) => { for (const e of list(exts)) KINDS.set(e, kind); };
add("docx", "docx docm dotx");
add("md", "md markdown mdown mkd textbundle textpack");
add("txt", "txt text log json jsonl yaml yml toml ini conf cfg env xml css scss less js mjs cjs jsx ts tsx py rb php java kt kts c h cc cpp hpp cs go rs swift m mm r pl lua sh bash zsh fish bat ps1 sql graphql gradle tex bib sty rst adoc org fountain spmd srt vtt ics vcf diff patch properties vue svelte astro blood");
add("pdf", "pdf");
add("html", "html htm xhtml");
add("image", "png jpg jpeg jfif gif webp avif bmp ico svg heic heif tif tiff");
add("sheet", "xlsx xlsm xltx xls xlt ods fods ots csv tsv");
add("slides", "pptx pptm ppsx potx ppt pps pot odp fodp otp odg fodg otg");
add("rtf", "rtf rtfd");
add("iwork", "pages numbers key");
add("odt", "odt ott fodt");
add("epub", "epub");
add("doc", "doc");
add("play", "fdx");
add("mail", "eml msg");
add("view", "wall");
add("media", "mp4 m4v mov webm mp3 m4a aac wav ogg oga flac opus");

/** Asked for every file, often, so it looks from the end and stops. */
export const extOf = (path: string): string => { const n = path.lastIndexOf("."); return n < 0 || n === path.length - 1 || path.indexOf("/", n) >= 0 ? "" : path.slice(n + 1).toLowerCase(); };
export const kindOf = (path: string): Kind => KINDS.get(extOf(path)) ?? "card";
/** Prose is written in place. Code and data are shown, so that nobody breaks a program by leaning on a key. */
export const canEdit = (path: string): boolean => /\.(docx|md|markdown|mdown|mkd|txt|text|fountain|spmd|org|rst|adoc|tex)$/i.test(path);

/** Files that are read, looked at or listened to. */
const HARMLESS = new Set(list("docx docm dotx doc rtf rtfd odt ott fodt pages md markdown mdown mkd txt text log json jsonl yaml yml toml csv tsv tex bib rst adoc org fountain spmd srt vtt fdx scriv scrivx pdf epub mobi azw3 xlsx xlsm xltx xls xlt ods fods ots numbers pptx pptm ppsx potx ppt pps pot odp fodp otp key odg fodg otg vsdx eml msg ics vcf gdoc gsheet gslides gdraw gform png jpg jpeg jfif gif webp avif bmp ico heic heif tif tiff dng cr2 cr3 nef arw raf psd ai indd sketch afdesign afphoto afpub mp4 m4v mov webm mkv avi wmv mp3 m4a aac wav ogg oga flac opus aif aiff wma")), PAGES = new Set(["html", "htm", "xhtml", "svg"]);
/** What happens if another program is asked to open this. Anything that isn't known could be a program itself, and who knows who put it in a folder that several people use. A page can run scripts, so one that was only just fetched counts as well; `here` is for files that are on this computer anyway. */
export const mayOpen = (path: string, here = false): "yes" | "program" => (HARMLESS.has(extOf(path)) || (here && PAGES.has(extOf(path))) ? "yes" : "program");
/** Why somebody is asked, or why it isn't done. */
export const couldBe = (path: string): string => `${extOf(path) ? `a file that ends in .${extOf(path)}` : "a file without an ending"} could be a program`;

/** Documents that live on a web site. The file on the disk only says where they are. */
const ONLINE: Record<string, readonly [what: string, at?: string]> = { gdoc: ["Google Doc", "document"], gsheet: ["Google Sheet", "spreadsheets"], gslides: ["Google Slides", "presentation"], gdraw: ["Google Drawing", "drawings"], gform: ["Google Form", "forms"], gmap: ["Google Map"], gsite: ["Google Site"], gjam: ["Google Jamboard"], gscript: ["Google Script"], url: ["Web page"], webloc: ["Web page"] };
export const onlineOf = (path: string): string => ONLINE[extOf(path)]?.[0] ?? "";
/** The address such a file holds. */
export function addressIn(path: string, text: string): string | null {
  const found = /^URL=(\S+)/m.exec(text)?.[1] ?? /<string>(https?:[^<]+)<\/string>/.exec(text)?.[1]?.replace(/&amp;/g, "&") ?? /"url"\s*:\s*"(https:[^"]+)"/.exec(text)?.[1], id = /"doc_id"\s*:\s*"([\w-]{8,})"/.exec(text)?.[1], at = ONLINE[extOf(path)]?.[1];
  return found && /^https?:/.test(found) ? found : id ? (at ? `https://docs.google.com/${at}/d/${id}/edit` : `https://drive.google.com/open?id=${id}`) : null;
}

export const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
export const titleOf = (path: string) => baseOf(path).replace(/\.[^.]+$/, "") || baseOf(path);
/** What a folder is called on the wall. A Scrivener project is a folder too, and Windows shows what an app keeps in iCloud by its address. */
export const folderName = (dir: string) => baseOf(dir).replace(/\.scriv$/i, "").replace(/^(iCloud|com|[A-Z0-9]{10})~.*?([^~])([^~]*)$/, (_, _a, first: string, rest: string) => first.toUpperCase() + rest);
export const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** Office lock files, hidden files and half-finished saves. */
export const isNoise = (name: string) => name.startsWith(".") || name.startsWith("~$") || name.startsWith("~WRL") || /\.(tmp|crdownload|part|download|partial)$|^(thumbs\.db|desktop\.ini|icon\r)$/i.test(name);

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** One path segment that every operating system accepts. */
export function cleanName(name: string): string {
  let s = name.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "-").replace(/^[\s.]+|[\s.]+$/g, "");
  if (RESERVED.test(s)) s = `_${s}`;
  if (s.length > 180) { const e = extOf(s); s = e ? `${s.slice(0, 180 - e.length - 1)}.${e}` : s.slice(0, 180); }
  return s || "Untitled";
}

/** Whether a path stays inside the folder it is in, as a disk may list it. */
export const staysIn = (path: unknown): path is string => typeof path === "string" && path.length < 4096 && !path.includes("\0") && !path.split("/").some((p) => !p || p === "." || p === "..");
/** The same for a path that came from somewhere else. Windows would read a backslash as a way into another folder. */
export const isPath = (path: unknown): path is string => staysIn(path) && !path.includes("\\");
/** Names of documents and groups. They become names of files, so nothing in them may lead anywhere. */
export const isId = (id: unknown): id is string => typeof id === "string" && /^(?!__)[A-Za-z0-9_-]{1,64}$/.test(id);

/**
 * A path that can only ever land inside the wall's folder, whatever the other side sent. Folders that are
 * there already (`known`) keep their names, even ones that another system wouldn't take: a file that is
 * moved or renamed must not end up in a new folder next to its own.
 */
export function cleanPath(path: string, known: (dir: string) => boolean = () => false): string {
  if (staysIn(path)) {
    const parts = path.split("/");
    for (let n = parts.length - 1; n > 0; n--) if (known(parts.slice(0, n).join("/"))) return [...parts.slice(0, n), ...parts.slice(n).map(cleanName)].join("/");
  }
  const parts = path.split(/[/\\]+/).filter((p) => p && p !== "." && p !== "..").map(cleanName);
  return parts.slice(-32).join("/") || "Untitled";
}

/** Adds " 2", " 3"… until nothing else has the name. `taken` holds lower-case paths. */
export function freePath(path: string, taken: ReadonlySet<string>): string {
  if (!taken.has(path.toLowerCase())) return path;
  const dir = dirOf(path), base = baseOf(path), ext = extOf(base), stem = ext ? base.slice(0, -ext.length - 1) : base;
  for (let n = 2; ; n++) {
    const next = join(dir, ext ? `${stem} ${n}.${ext}` : `${stem} ${n}`);
    if (!taken.has(next.toLowerCase())) return next;
  }
}

/** "Chapter 3 (Studio Mac, Dec 28 9.59 PM).docx": the copy that is kept when two edits collide. */
export function copyPath(path: string, who: string, when: Date): string {
  const dir = dirOf(path), base = baseOf(path), ext = extOf(base), stem = ext ? base.slice(0, -ext.length - 1) : base;
  const day = when.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(":", ".").replace(/\s/g, " ");
  return join(dir, cleanName(`${stem} (${who}, ${day} ${time})${ext ? `.${ext}` : ""}`));
}

/** Folders that a cloud drive keeps in step, by the names those drives give them. */
export const isCloudFolder = (where: string): boolean => /CloudStorage|com~apple~CloudDocs|(^|[\\/])(Dropbox|OneDrive|iCloudDrive|Google ?Drive|My Drive|Nextcloud|ownCloud|MEGA|Box|pCloud ?Drive|Proton ?Drive|Syncthing|Sync)( ?[-(][^\\/]*)?([\\/]|$)/i.test(where);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** "Chapter 2" before "Chapter 10". */
export const byName = (a: string, b: string) => collator.compare(a, b);

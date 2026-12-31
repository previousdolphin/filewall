// What the wall needs from a storage, whatever kind it is: a disk, a bucket, a server.

export interface Entry {
  /** Inside the storage, with forward slashes. */
  path: string;
  size: number;
  /** Last change, in milliseconds. */
  mtime: number;
  /** Changes when the contents change: size and date on a disk, an ETag on a server. */
  stamp: string;
  /** Stays the same when a file is renamed or moved, where the storage knows such a thing. */
  key?: string;
  /** Listed, but its contents are still in someone's cloud and not on this computer. */
  away?: boolean;
  /** It looks like one file, but it is a folder. */
  folder?: boolean;
  /** Its place in an order that someone chose. Files without one go by name. */
  seq?: number;
}

/** Someone else changed the file first. */
export class Changed extends Error { constructor() { super("The file changed in the meantime."); } }

export interface Note { name: string; stamp: string; size: number }

export interface Disk {
  /** Seconds between full looks when nothing says what changed. */
  readonly pace: number;
  /**
   * Finds every file, handing them over as it goes. Folders it couldn't read come back in `blind`:
   * what was in them is unknown, which is not the same as gone. `drawers` are the folders with a drawer in them.
   */
  walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[]; drawers: string[] }>;
  /** One folder, not what is inside its folders. Null when the folder isn't there. */
  look?(dir: string): Promise<{ files: Entry[]; dirs: string[]; drawer?: boolean } | null>;
  /** Every file in a folder that acts as one, for storages that can list them all at once. */
  inside?(path: string): Promise<Entry[]>;
  /** Tells which folders changed, or null when it only knows that something did. */
  watch?(changed: (dirs: string[] | null) => void): () => void;
  stat(path: string): Promise<Entry | null>;
  /** Folders are only the beginnings of names here, so one without files isn't there and needn't be. */
  flat?: boolean;
  /** Whether this person may change a file, as far as that can be known without trying. */
  may?(path: string): Promise<boolean>;
  read(path: string): Promise<{ bytes: Uint8Array; entry: Entry }>;
  /** `was` is the stamp the file must still have, or null if there must be no file yet. Throws Changed otherwise. */
  write(path: string, bytes: Uint8Array, was: string | null): Promise<Entry>;
  move(from: string, to: string): Promise<Entry>;
  /** Lets go of whatever it holds open. */
  close?(): void;
  trash(path: string): Promise<void>;
  /**
   * The wall's own drawers, hidden ".wall" folders beside the documents. `at` is the folder the drawer is in; without
   * it, it is the one at the top. What is written about a document goes in the drawer of its own folder, so it has
   * the same readers as the document, whoever may open what in this storage.
   */
  notes: {
    list(dir: string, at?: string): Promise<Note[]>;
    /** The folders below the top whose drawers have something in `dir`, as of the last walk. Null, or not there at all, if that isn't known without asking in each. */
    homes?(dir: string): string[] | null;
    read(name: string, at?: string): Promise<Uint8Array | null>;
    /** `fresh` only writes it if there is none of that name, and fails with Changed otherwise. Answers the stamp it has now, if that is known. */
    write(name: string, bytes: Uint8Array, at?: string, fresh?: boolean): Promise<string | void>;
    remove(name: string, at?: string): Promise<void>;
    /** Copies a document into the drawer without carrying it through here. */
    copy(path: string, name: string, at?: string): Promise<void>;
  };
}

export const DRAWER = ".wall";
/** A name in the drawer of a folder. */
export const inDrawer = (at: string, name: string): string => `${at ? `${at}/` : ""}${DRAWER}/${name}`;
/** What other devices leave in a drawer, which has to be read as soon as it changes. */
export const NEWS = new Set(["layout", "names", "proposals", "notes", "place.json"]);
/** The folder whose drawer a path leads into, and which part of the drawer. Null for anything else. */
export function drawerOf(parts: string[]): { at: string; part: string } | null { const i = parts.indexOf(DRAWER); return i < 0 ? null : { at: parts.slice(0, i).join("/"), part: parts[i + 1] ?? "" }; }

/** Something the storage doesn't let this person do, in plain words. */
export class NotAllowed extends Error { readonly status = 403; }
/** The storage lets this person read here, and nothing more. */
export function denied(e: unknown): boolean { const { code, status, name } = (e ?? {}) as { code?: string; status?: number; name?: string }; return code === "EACCES" || code === "EPERM" || code === "EROFS" || status === 401 || status === 403 || name === "NotAllowedError" || name === "NoModificationAllowedError"; }

/** The same, for an error that has already been put into words, or that came from the other side of the app as text. */
export const refusal = (e: unknown): boolean => denied(e) || /\b(?:isn['’]t|aren['’]t) allowed\b/.test(e instanceof Error ? e.message : String(e));

/** Folders that hold programs, caches and other machinery rather than anyone's documents. */
const MACHINERY = new Set(["node_modules", "__pycache__", "venv", "appdata", "application data", "programdata", "program files", "program files (x86)", "$recycle.bin", "system volume information", "perflogs", "lost+found", "@eadir", "bower_components", "deriveddata"]);
/** Folders that pretend to be a single file. What is inside them means nothing on its own. */
const BUNDLE = /\.(app|bundle|framework|photoslibrary|musiclibrary|tvlibrary|photolibrary|aplibrary|fcpbundle|imovielibrary|lrdata|lrlibrary|xcodeproj|xcworkspace|playground|plugin|kext|sparsebundle|backupdb|logicx|band|abbu|scptd|rtfd|scriv|pages|numbers|key|dayone|ulysses|textbundle)$/i;

/** The system's own folders with everyday names. Only where they stand tells them from a library of films or a folder about windows. */
const SYSTEM = /^\/Library(\/|$)|^(\/Volumes\/[^/]+)?(\/System|\/Users\/[^/]+)\/Library(\/|$)|^[a-z]:[\\/](Windows|Recovery)([\\/]|$)/i;
export const isSystem = (whole: string): boolean => SYSTEM.test(whole);

/** What to do with a folder: go in, treat it as one file, or pass by. */
export function folderIs(name: string): "open" | "one" | "skip" {
  if (name.startsWith(".") || MACHINERY.has(name.toLowerCase())) return "skip";
  return BUNDLE.test(name) ? "one" : "open";
}

/** A short name made from the text. The same text gives the same name on every computer. */
export function idOf(text: string): string {
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = 0xdeadbeef;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067); b = c ^ Math.imul(b ^ k, 2869860233); c = d ^ Math.imul(c ^ k, 951274213); d = a ^ Math.imul(d ^ k, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067); b = Math.imul(d ^ (b >>> 22), 2869860233); c = Math.imul(a ^ (c >>> 17), 951274213); d = Math.imul(b ^ (d >>> 19), 2716044179);
  a ^= b ^ c ^ d;
  const s = (n: number) => (n >>> 0).toString(36).padStart(7, "0");
  return (s(a) + s(b) + s(c)).slice(-18);
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  let s = "";
  for (const n of d) s += n.toString(16).padStart(2, "0");
  return s;
}
export const randomId = (): string => idOf([...crypto.getRandomValues(new Uint32Array(6))].join("-"));

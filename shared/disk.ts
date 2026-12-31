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

export interface Note { name: string; stamp: string }

export interface Disk {
  /** Seconds between full looks when nothing says what changed. */
  readonly pace: number;
  /**
   * Finds every file, handing them over as it goes. Folders it couldn't read come back in `blind`:
   * what was in them is unknown, which is not the same as gone.
   */
  walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[] }>;
  /** One folder, not what is inside its folders. Null when the folder isn't there. */
  look?(dir: string): Promise<{ files: Entry[]; dirs: string[] } | null>;
  /** Every file in a folder that acts as one, for storages that can list them all at once. */
  inside?(path: string): Promise<Entry[]>;
  /** Tells which folders changed, or null when it only knows that something did. */
  watch?(changed: (dirs: string[] | null) => void): () => void;
  stat(path: string): Promise<Entry | null>;
  read(path: string): Promise<{ bytes: Uint8Array; entry: Entry }>;
  /** `was` is the stamp the file must still have, or null if there must be no file yet. Throws Changed otherwise. */
  write(path: string, bytes: Uint8Array, was: string | null): Promise<Entry>;
  move(from: string, to: string): Promise<Entry>;
  trash(path: string): Promise<void>;
  /** The wall's own drawer, a hidden ".wall" folder beside the documents. */
  notes: {
    list(dir: string): Promise<Note[]>;
    read(name: string): Promise<Uint8Array | null>;
    write(name: string, bytes: Uint8Array): Promise<void>;
    remove(name: string): Promise<void>;
    /** Copies a document into the drawer without carrying it through here. */
    copy(path: string, name: string): Promise<void>;
  };
}

export const DRAWER = ".wall";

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

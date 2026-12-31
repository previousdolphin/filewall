import type { Answer, Left } from "../../shared/find.ts";
import type { Apart, Others } from "../../shared/copies.ts";
import type { Part } from "../../shared/hub.ts";
import type { Written } from "../../shared/place.ts";
import type { Doc, Group, GroupPatch, MetaPatch, Place, Version } from "../../shared/types.ts";

export type { Answer, Apart, Left, Others, Part, Written };
export interface SyncState { state: "off" | "ok" | "busy" | "offline" | "refused"; pending: number; at: number; error?: string; url?: string }
export interface WallInfo { id: string; name: string; parts: Part[]; docs: Doc[]; groups: Group[] }
/** What is known about a document without drawing it: how long it is, and roughly what its first page looks like. */
export interface Look { id: string; pages: number; look: string }

export type StoreEvent =
  | { type: "rows"; docs: Doc[]; groups: Group[] }
  | { type: "wall"; wall: WallInfo | null }
  | { type: "part"; part: Part }
  | { type: "parts"; parts: Part[]; name?: string }
  /** These documents have been read since they were last asked about. */
  | { type: "read"; ids: string[] }
  | { type: "sync"; sync: SyncState; part?: string }
  | { type: "notice"; text: string; tone?: "calm" | "warn" }
  | { type: "vanished"; part: string; ids: string[] }
  | { type: "apart"; part: string; ids: string[]; names: string[]; lost: string[]; none: string[]; cloud: "sure" | "unsure" | "off" }
  /** An agent wants something from the window. The answer goes back with the same number. */
  | { type: "ask"; ask: number; what: "where" | "show" | "group" | "layout" | "shape" | "puzzle" | "look" | "allow" | "save" | "never mind"; by: string; data: unknown }
  /** Who is connected, or what they may do, has changed. */
  | { type: "agents" }
  /** What agents and people suggested, or what was said about it, has changed. */
  | { type: "suggestions" }
  | { type: "did"; by: string; say: string; n: number; can: boolean }
  | { type: "command"; name: string };

export interface PickSpot { name: string; path: string; note: string }
/** The ways to bring in storage. The desktop app, and the web app, each do it their own way. */
export interface StorageDesk {
  /** Whether a folder on this computer can be picked. */
  readonly picks: boolean;
  spots(): Promise<PickSpot[]>;
  openSpot(path: string, name: string): Promise<void>;
  /** Several at once, side by side on one wall. */
  openMany?(spots: PickSpot[]): Promise<void>;
  chooseFolder(): Promise<boolean>;
  connect(kind: "bucket" | "server", fields: Record<string, string>): Promise<{ error?: string }>;
  drop?(id: string): Promise<void>;
  show?(id: string): void;
}

/** Files of which one copy was let go of. */
export interface ApartDesk {
  list(): Promise<Apart[]>;
  /** Onto this computer again. Answers with the names of those that aren't there any more. */
  bringBack(part: string, ids: string[]): Promise<string[]>;
  /** To the cloud again. */
  sendUp(part: string, ids: string[]): Promise<void>;
  /** Deletes the cloud's copy. The ones that are nowhere else stay and are the answer, unless somebody is `sure`. */
  deleteThere(part: string, ids: string[], sure?: boolean): Promise<string[]>;
}

/** Where the wall's documents live. The desktop app and the web app each bring their own. */
export interface Store {
  readonly kind: "desktop" | "web";
  load(): Promise<WallInfo | null>;
  read(id: string): Promise<{ bytes: Uint8Array; stamp: string }>;
  /** `base` is the stamp of the contents the edit started from. */
  write(id: string, bytes: Uint8Array, base: string): Promise<Written>;
  /** `at` is the date the file has where it comes from. */
  create(path: string, bytes: Uint8Array, place: Place | null, part?: string, at?: number): Promise<Doc>;
  patch(docs: MetaPatch[], groups: GroupPatch[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
  /** Before something is deleted: whether there is another copy of it. Only for a wall that is on computers and in a cloud. */
  others?(ids: string[]): Promise<Others>;
  /** What is only in the cloud or only on this computer, and what can be done about that. */
  readonly apart?: ApartDesk;
  versions(id: string): Promise<Version[]>;
  readVersion(id: string, hash: string): Promise<Uint8Array>;
  /** Searches the documents that have been read, drawn or not. */
  /** What each storage has to say about it. `parts` are the words that are left to look for where a name has the others. */
  find(q: string, parts: Left[], stop?: AbortSignal): Promise<Answer[]>;
  /** Documents that are equal, byte for byte, where that takes more than comparing what is known. */
  same?(): Promise<string[][]>;
  /** Words that run through some of the documents. */
  themes?(): Promise<{ word: string; docs: number }[]>;
  looks(ids: string[]): Promise<Look[]>;
  keepLook(id: string, stamp: string, look: Omit<Look, "id">): void;
  /** A picture made by the computer itself, for files the wall can't draw. `large` is for looking at up close. Empty when there is none. */
  picture(id: string, large?: boolean): Promise<string>;
  syncNow(): void;
  confirmVanished?(part: string): void;
  /** Says which of the people who arranged a storage is the one here, or null for none of them. */
  settle?(part: string, who: string | null): Promise<void>;
  /** Whether this person may change a document, as far as that can be known before trying. */
  mayChange?(id: string): Promise<boolean>;
  /** Brings back documents that have just been deleted, for storages without a trash that people can open. */
  putBack?(docs: Doc[]): Promise<void>;
  /** Set by the wall: saves what is being written, before a storage is taken away. False if that didn't work. */
  leaving?: () => Promise<boolean>;
  /** For adding to the wall that is open, where that is possible. */
  readonly desk?: StorageDesk;
  on(fn: (e: StoreEvent) => void): () => void;
}

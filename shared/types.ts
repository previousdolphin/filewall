// The rows that the desktop app, the web app and the cloud all agree on.

/** How a file is drawn. "card" is for anything the wall can only name. */
export type Kind = "docx" | "md" | "txt" | "pdf" | "html" | "image" | "sheet" | "slides" | "rtf" | "odt" | "epub" | "doc" | "iwork" | "play" | "mail" | "media" | "view" | "card";

/**
 * Where a window sits. There are no coordinates: a window belongs to a group, stands in one of its
 * columns, and has a place in that column's order. Two windows can't overlap because there is no way
 * to write down an overlap, not even when two computers rearrange the wall offline and then sync.
 */
export interface Place {
  grp: string;
  /** Sort key of the column. Windows that share it are in the same column. */
  col: string;
  /** Sort key inside the column, top to bottom. */
  ord: string;
  /** Height in lattice rows. Four rows show one page. */
  rows: number;
  /** Show every page, whatever the page count. Wins over `rows`. */
  fit: boolean;
  /** Folded down to its title. Wins over both. */
  min: boolean;
  /** The outline of the window, as shared/shape.ts knows it. None, or empty, is an ordinary window. */
  shape?: string;
}

/** Everything about a document except its contents. The newest `lt` wins. */
export interface Meta extends Place {
  id: string;
  /** Path inside the wall's folder, always with forward slashes. */
  path: string;
  /** When this row was last changed by a person, in milliseconds. */
  lt: number;
  /** On its way to the cloud: the name the cloud had for it when this device last heard. If that is `path`, nobody renamed it here. */
  was?: string;
}

export interface Doc extends Meta {
  /** Changes whenever the contents do. Together with the id it names one exact set of pages. */
  stamp: string;
  /** SHA-256 of the contents, or empty while nobody has had a reason to read the file. */
  hash: string;
  size: number;
  /** Which storage it is in. */
  part?: string;
  /** In a shared view: the place of a document that this person can't open. */
  shut?: boolean;
  /** Listed, but its contents are still in someone's cloud and not on this computer. */
  away?: boolean;
  /** Goes up by one each time the contents change in the cloud. 0 means never uploaded. */
  rev: number;
  /** The device that last changed the contents, and when. */
  by: string;
  at: number;
  gone: boolean;
}

export interface Group {
  id: string;
  /** Empty for a window that stands on its own. */
  name: string;
  /** Wanted position: quarter columns across, rows down. */
  x: number;
  y: number;
  lt: number;
  gone: boolean;
  /** What stands behind it, as shared/things.ts knows it. None, or empty, is whatever the look says. */
  set?: string;
  /** The box it is kept in, "box" for example, and "box open" while that is open. None, or empty, is no box. */
  box?: string;
  /** Which storage its documents are in. */
  part?: string;
  /** When it last grew by itself. Its neighbours make room for it, on this device only. */
  hold?: number;
}

export interface Version {
  hash: string;
  size: number;
  by: string;
  at: number;
}

export interface Changes {
  /** Made once for each cloud. If it is another one than the last time, or `seq` went back, this cloud doesn't remember what was agreed with it. */
  epoch?: string;
  /** Pass this back as `since` next time. */
  seq: number;
  name: string;
  docs: Doc[];
  groups: Group[];
  /** There is more after `seq`. */
  more?: boolean;
}

/** Which copies there are of some documents, as far as the cloud knows. */
export interface Where {
  /** Those the cloud has heard of. `gone` if its own copy was deleted. `on` are the holders that have the contents it has now, or had last. `kept` says for one that is gone who still has what. */
  docs: { id: string; rev: number; hash: string; gone: boolean; on: string[]; kept?: [holder: string, hash: string][] }[];
  holders: Holder[];
}
/** A computer that keeps the whole wall, and when the cloud last heard from it. */
export interface Holder { id: string; name: string; at: number; /** It and those that look at the same folder. All of them together have one copy. */ same?: string[] }
/**
 * What a computer says about its copies: it has followed everything up to `seq`, and has all of it as it is in the cloud,
 * except for what is on its list. `-id` is a document it doesn't have, or not like that. `+id hash` is one that was deleted
 * in the cloud and is still here, with these contents. Nobody is thought to have such a one without having said so.
 * `sum` stands for the whole list. What changed in it since `from` comes along, or all of it.
 */
export interface Holding { id: string; name: string; seq: number; sum: string; /** The id it went by before. */ was?: string; /** Computers that look at the same folder. */ same?: string[]; /** It doesn't follow any more, so its copies don't count. */ leaves?: boolean; from?: string; adds?: string[]; drops?: string[]; all?: string[] }

/** What was read from a document, on its way to the cloud. */
export interface Lent { id: string; hash: string; pages: number; look: string; text: string }

export type MetaPatch = Partial<Omit<Meta, "id" | "lt">> & { id: string };
export type GroupPatch = Partial<Omit<Group, "id" | "lt">> & { id: string };

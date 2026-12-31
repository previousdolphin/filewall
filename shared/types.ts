// The rows that the desktop app, the web app and the cloud all agree on.

/** How a file is drawn. "card" is for anything the wall can only name. */
export type Kind = "docx" | "md" | "txt" | "pdf" | "html" | "image" | "sheet" | "slides" | "rtf" | "odt" | "epub" | "doc" | "iwork" | "play" | "mail" | "media" | "card";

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
}

export interface Doc extends Meta {
  /** Changes whenever the contents do. Together with the id it names one exact set of pages. */
  stamp: string;
  /** SHA-256 of the contents, or empty while nobody has had a reason to read the file. */
  hash: string;
  size: number;
  /** Which storage it is in. */
  part?: string;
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
  /** Pass this back as `since` next time. */
  seq: number;
  name: string;
  docs: Doc[];
  groups: Group[];
}

/** What was read from a document, on its way to the cloud. */
export interface Lent { id: string; hash: string; pages: number; look: string; text: string }

export type MetaPatch = Partial<Omit<Meta, "id" | "lt">> & { id: string };
export type GroupPatch = Partial<Omit<Group, "id" | "lt">> & { id: string };

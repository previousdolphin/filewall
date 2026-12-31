// The index of a storage: every document in it with its id and where it hangs. Each device writes its own, so no two
// ever write the same file. It says whose it is. The devices of one person follow each other, and the newest word about
// each document counts; what other people have moved around stays theirs. It is what makes a wall the same on the next
// computer somebody opens the folder with.
//
// The index is at the top of the storage, where everybody can read it who has any part of it. So it names no file: a
// line has the document's id, and a key made from its path if that is something else. Whoever can see the file can work
// out the key. Nobody else learns what it is called.
//
// On a large wall it is cut into pieces by id. Moving one window then rewrites one of them, not 20 MB.
export type DocLine = [id: string, key: string, grp: string, col: string, ord: string, rows: number, fit: number, min: number, lt: number, shape?: string | null];
/** What a group is called: its name, 0 if it is called like the folder, or 1 if the name is kept where its documents are. */
export type GroupLine = [id: string, name: string | 0 | 1, x: number, y: number, lt: number, gone: number, set?: string | null, box?: string | null];
export interface Layout { format?: number; /** Which storage it is about, in case the storage's own name tag gets lost. */ place?: string; device?: string; /** The name of the person. */ by?: string; docs: DocLine[]; groups: GroupLine[] }

/** How many letters of the pieces' names tell them apart: one piece, 16 or 256. */
export const depthFor = (docs: number): number => (docs <= 4000 ? 0 : docs <= 64_000 ? 1 : 2);
/** Which piece a document is in. A number, because on a large wall this is asked 250,000 times after every move. */
export function pieceOf(id: string, depth: number): number {
  if (!depth) return 0;
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) & (16 ** depth - 1);
}
export const lettersOf = (piece: number, depth: number): string => (depth ? piece.toString(16).padStart(depth, "0") : "");
/** Groups go in a file of their own as soon as there are several. */
export const GROUPS = "groups";
export const nameOfPiece = (sign: string, piece: string): string => `${sign}${piece ? `~${piece}` : ""}.json`;
/** Whose part of the index it is: the person, if they said who they are, and the device. */
export const signOf = (name: string): string => name.replace(/\.json$/, "").split("~")[0]!;
export const deviceOf = (name: string): string => signOf(name).split(".").at(-1)!;
export const whoOf = (name: string): string => { const s = signOf(name), i = s.indexOf("."); return i < 0 ? "" : s.slice(0, i); };
/** Groups first, because a document can only hang in one that is known. */
export const inOrder = (a: string, b: string): number => Number(b.endsWith(`~${GROUPS}.json`)) - Number(a.endsWith(`~${GROUPS}.json`)) || (a < b ? -1 : a > b ? 1 : 0);

/** A few at a time. One after the other is slow over a network, and all at once is rude. */
export async function few<T>(list: Iterable<T>, job: (v: T) => Promise<void>, most = 8): Promise<void> {
  const it = list[Symbol.iterator]();
  await Promise.all(Array.from({ length: most }, async () => { for (let r = it.next(); !r.done; r = it.next()) await job(r.value); }));
}

// The index of a storage: every document in it with its id, its name and where it hangs. Each device writes its own
// and reads the others', so no two ever write the same file, and the newest word about each document counts. It is
// what makes a wall the same on the next computer that opens the folder.
//
// On a large wall it is cut into pieces by id. Moving one window then rewrites one of them, not 30 MB.
export type DocLine = [id: string, path: string, grp: string, col: string, ord: string, rows: number, fit: number, min: number, lt: number, shape?: string | null];
export type GroupLine = [id: string, name: string, x: number, y: number, lt: number, gone: number, set?: string | null, box?: string | null];
export interface Layout { device?: string; docs: DocLine[]; groups: GroupLine[] }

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
export const nameOfPiece = (device: string, piece: string): string => `${device}${piece ? `~${piece}` : ""}.json`;
export const deviceOf = (name: string): string => name.replace(/\.json$/, "").split("~")[0]!;
/** Groups first, because a document can only hang in one that is known. */
export const inOrder = (a: string, b: string): number => Number(b.endsWith(`~${GROUPS}.json`)) - Number(a.endsWith(`~${GROUPS}.json`)) || (a < b ? -1 : a > b ? 1 : 0);

/** A few at a time. One after the other is slow over a network, and all at once is rude. */
export async function few<T>(list: Iterable<T>, job: (v: T) => Promise<void>, most = 8): Promise<void> {
  const it = list[Symbol.iterator]();
  await Promise.all(Array.from({ length: most }, async () => { for (let r = it.next(); !r.done; r = it.next()) await job(r.value); }));
}

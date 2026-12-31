// Before a wall is left, whether for another one or because the app is quitting.

/** What the window says about the words that are being written: all saved, not all of them, or nothing at all because it doesn't answer. */
export type Saved = "saved" | "unsaved" | "silent";

/** Asks the window to save, and waits for its answer, but not for ever. */
export const saveFirst = (flush: () => Promise<boolean>, ms: number): Promise<Saved> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([flush().then((ok): Saved => (ok ? "saved" : "unsaved"), (): Saved => "silent"), new Promise<Saved>((ok) => { t = setTimeout(() => ok("silent"), ms); })]).finally(() => clearTimeout(t));
};

/** Whether it is all right to go. Only the person can say so while something isn't saved. */
export async function mayLeave(flush: () => Promise<boolean>, ask: () => Promise<boolean>, ms = 8000): Promise<boolean> {
  return (await saveFirst(flush, ms)) === "saved" || (await ask());
}

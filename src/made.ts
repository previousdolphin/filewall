// Which views were made on this computer. Those are changed for everybody right away; in others one has to say so first.
const KEY = "wall-made";
export const madeHere = (): string[] => { try { const l = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown; return Array.isArray(l) ? l.filter((v) => typeof v === "string") : []; } catch { return []; } };
export function made(view: string): void { try { localStorage.setItem(KEY, JSON.stringify([...madeHere().filter((v) => v !== view), view].slice(-500))); } catch { /* private window */ } }

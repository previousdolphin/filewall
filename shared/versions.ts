// Which earlier versions are worth keeping. Writing makes a new one every few seconds, so a fixed number of them
// would only reach back a few minutes. Instead they get sparser the older they are.

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** Up to this age, the last version of every stretch this long is kept. Each stretch fits into the next one. */
const STEPS: [age: number, every: number][] = [[2 * HOUR, MINUTE], [2 * DAY, 10 * MINUTE], [60 * DAY, HOUR], [Infinity, DAY]];
const LATEST = 40;

/** Picks from the times when versions were made. `first` is one that always stays. */
export function worthKeeping(at: number[], now: number, first = -1): Set<number> {
  const keep = new Set<number>(first >= 0 ? [first] : []), taken = new Set<string>(), order = at.map((_, i) => i).sort((a, b) => at[b]! - at[a]! || b - a);
  order.forEach((i, n) => {
    const every = STEPS.find(([age]) => now - at[i]! <= age)![1], stretch = `${every} ${Math.floor(at[i]! / every)}`;
    if (n < LATEST || !taken.has(stretch)) keep.add(i);
    taken.add(stretch);
  });
  return keep;
}

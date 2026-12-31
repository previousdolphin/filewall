// XML as a tree of plain objects, for places where there is no DOM. Names lose what stands before the colon.
export interface Twig { name: string; attrs: Record<string, string>; kids: Twig[]; text: string }

const open = /<(?:!--[\s\S]*?--|[?!][^>]*|(\/)?([\w.:-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?)>|([^<]+)/g, plain = (s: string) => s.replace(/&(?:lt|gt|amp|quot|apos|#(\d+)|#x([\da-f]+));/gi, (all, d?: string, x?: string) => (d || x ? String.fromCodePoint(Math.min(0x10ffff, d ? Number(d) : parseInt(x!, 16))) : ({ "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": '"', "&apos;": "'" } as Record<string, string>)[all] ?? all));
export function tree(xml: string): Twig {
  const root: Twig = { name: "", attrs: {}, kids: [], text: "" }, way = [root];
  for (const [, end, name, attrs, single, text] of xml.matchAll(open)) {
    const at = way.at(-1)!;
    if (text !== undefined) { if (at !== root && text.trim()) at.text += plain(text); continue; }
    if (!name) continue;
    if (end) { if (way.length > 1) way.pop(); continue; }
    const t: Twig = { name: name.replace(/^.*:/, ""), attrs: {}, kids: [], text: "" };
    for (const [, k, a, b] of attrs!.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) t.attrs[k!.replace(/^.*:/, "")] ??= plain(a ?? b ?? "");
    at.kids.push(t);
    if (!single) way.push(t);
  }
  return root;
}
export const twigs = (t: Twig | undefined, name: string): Twig[] => (t ? t.kids.flatMap((k) => [...(k.name === name ? [k] : []), ...twigs(k, name)]) : []);
export const twig = (t: Twig | undefined, name: string): Twig | undefined => { for (const k of t?.kids ?? []) { if (k.name === name) return k; const q = twig(k, name); if (q) return q; } return undefined; };
export const words = (t: Twig | undefined): string => (t ? t.text + t.kids.map(words).join("") : "");

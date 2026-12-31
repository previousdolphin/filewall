// Walking through XML by the names after the colon, whatever stands in front of it.
export const parse = (xml: string) => new DOMParser().parseFromString(xml, "application/xml");
/** Children, and children's children. */
export const all = (n: Element | Document | null | undefined, name: string): Element[] => (n ? [...n.getElementsByTagNameNS("*", name)] : []);
export const first = (n: Element | Document | null | undefined, name: string): Element | null => n?.getElementsByTagNameNS("*", name)[0] ?? null;
export const kids = (n: Element | null | undefined, name?: string): Element[] => [...(n?.children ?? [])].filter((c) => !name || c.localName === name);
export const kid = (n: Element | null | undefined, name: string): Element | null => { for (const c of n?.children ?? []) if (c.localName === name) return c; return null; };
export const attr = (n: Element | null | undefined, name: string): string | null => { if (n) for (const a of n.attributes) if (a.localName === name) return a.value; return null; };
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// The little that the two kinds of server have in common.

export class NetError extends Error { readonly status: number; constructor(status: number, text: string) { super(text); this.status = status; } }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks again when the line drops, also in the middle of an answer, or when the server is overloaded. Anything else is
 *  an answer. A long one may take as long as it needs, as long as something keeps coming. */
export async function ask(make: () => Promise<[string, RequestInit]> | [string, RequestInit], o: { wait?: number; tries?: number; /** It changes nothing, so it can be asked twice. */ safe?: boolean; /** Ends it at once. */ stop?: AbortSignal } = {}): Promise<Response> {
  for (let n = 1; ; n++) {
    const line = new AbortController(), last = n >= (o.tries ?? 4);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const wait = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(() => line.abort(new DOMException("The server took too long.", "TimeoutError")), ms); };
    try {
      wait(o.wait ?? 60_000);
      const [url, init] = await make(), r = await fetch(url, { ...init, signal: o.stop ? AbortSignal.any([line.signal, o.stop]) : line.signal }), parts: Uint8Array[] = [];
      try { if (r.body) for (const reader = r.body.getReader(); ; ) { wait(60_000); const { done, value } = await reader.read(); if (done) break; parts.push(value); } } catch (e) { if (o.safe ?? /^(GET|HEAD|PROPFIND)$/.test(init.method ?? "GET")) throw e; }
      if (last || ![429, 500, 502, 503, 504].includes(r.status)) return new Response([204, 205, 304].includes(r.status) ? null : new Blob(parts as ConstructorParameters<typeof Blob>[0]), { status: r.status, statusText: r.statusText, headers: r.headers });
    } catch (e) { if (last || o.stop?.aborted) throw new Error(plain(e)); }
    finally { if (timer) clearTimeout(timer); }
    await sleep(300 * 2 ** n + Math.random() * 200);
  }
}

/** Says what is wrong with a connection in words that help. */
export function plain(e: unknown): string {
  const text = e instanceof Error ? `${e.message} ${String((e as { cause?: { code?: string; message?: string } }).cause?.code ?? "")} ${String((e as { cause?: { message?: string } }).cause?.message ?? "")}` : String(e);
  if (/ENOTFOUND|EAI_AGAIN/.test(text)) return "there is no server at that address, or this computer is offline";
  if (/ECONNREFUSED/.test(text)) return "the server isn't answering";
  if (/certificate|CERT_|SSL|TLS/i.test(text)) return "the server's certificate can't be trusted";
  if (/abort|timed? ?out|TIMEOUT/i.test(text)) return "the server took too long to answer";
  if (/fetch failed|Failed to fetch|NetworkError|ECONNRESET|terminated|socket/i.test(text)) return "the connection dropped";
  return e instanceof Error ? e.message : String(e);
}

/** This computer, or one at home. Goes by the address itself: "10.evil.com" only looks like one. */
function near(host: string): boolean {
  if (host === "localhost" || host.endsWith(".local")) return true;
  const v4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host)?.slice(1).map(Number);
  if (v4) return v4[0] === 127 || v4[0] === 10 || (v4[0] === 192 && v4[1] === 168) || (v4[0] === 172 && v4[1]! >= 16 && v4[1]! <= 31);
  return /^\[(::1|f[cd][0-9a-f]{2}:.*|fe[89ab][0-9a-f]:.*)\]$/.test(host);
}
/** An address as people type it. Without https it may only lead to a computer nearby, as anyone on the way could read along. `what` is what they would see. */
export function addressOf(typed: string, what: string): URL {
  const at = typed.trim(), u = new URL(/^https?:\/\//i.test(at) ? at : `https://${at}`);
  if (u.protocol !== "https:" && !near(u.hostname)) throw new Error(`the address has to start with https, or ${what} would travel in the open`);
  return u;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const unescape = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, c: string) => { if (c[0] !== "#") return NAMED[c] ?? m; const n = c[1] === "x" || c[1] === "X" ? parseInt(c.slice(2), 16) : Number(c.slice(1)); return n <= 0x10ffff ? String.fromCodePoint(n) : m; });

/** Every element with this name, whatever prefix the server gives it, as raw text. */
export function tags(xml: string, name: string): string[] {
  const out: string[] = [], re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${name}\\s*>)`, "gi");
  for (const m of xml.matchAll(re)) out.push(m[1] ?? "");
  return out;
}
/** Whether a list arrived to its very end. A line can break off in the middle without anybody saying so, and what is missing then would look deleted. */
export function whole(xml: string, name: string): string {
  if (!new RegExp(`(?:</(?:[\\w-]+:)?${name}\\s*>|<(?:[\\w-]+:)?${name}[^>]*/>)\\s*$`, "i").test(xml.slice(-400))) throw new NetError(502, "the list of files arrived incomplete");
  return xml;
}
export const tag = (xml: string, name: string): string | null => { const t = tags(xml, name)[0]; return t === undefined ? null : unescape(t.trim()); };

/** Runs a job for each thing in a list that may still grow, a few at a time. */
export async function together<T>(queue: T[], hands: number, job: (t: T) => Promise<void>, stop: () => boolean = () => false): Promise<void> {
  let busy = 0, wrong: unknown = null;
  await new Promise<void>((done) => {
    const next = () => {
      while (busy < hands && queue.length && !stop() && !wrong) { busy++; job(queue.pop()!).catch((e) => { wrong ??= e; }).finally(() => { busy--; next(); }); }
      if (!busy) done();
    };
    next();
  });
  if (wrong) throw wrong;
}

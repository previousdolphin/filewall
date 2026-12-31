// Letters saved from a mail program: .eml, which nearly all of them write, and Outlook's own .msg.
import { isOle, Box } from "./ole.ts";

export interface Mail { subject: string; from: string; to: string; cc: string; date: string; /** One of these two holds the letter. */ html: string; text: string; /** What was attached, by name. */ files: string[] }

const latin = new TextDecoder("latin1");
const decode = (b: Uint8Array, charset: string): string => { try { return new TextDecoder(charset || "utf-8").decode(b); } catch { return new TextDecoder().decode(b); } };
const raw = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const from64 = (s: string): Uint8Array => { try { return raw(atob(s.replace(/[^A-Za-z0-9+/]/g, "").replace(/=+$/, ""))); } catch { return new Uint8Array(); } };
const quoted = (s: string): Uint8Array => raw(s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
/** "=?utf-8?Q?Caf=C3=A9?=" is how anything but plain letters travels in a heading. */
const heading = (s: string): string => s.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, "$1").replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, set: string, how: string, t: string) => decode(/b/i.test(how) ? from64(t) : quoted(t.replace(/_/g, " ")), set)).trim();

interface Part { heads: Map<string, string>; body: string }
function split(s: string): Part {
  const at = /\r?\n\r?\n/.exec(s), top = at ? s.slice(0, at.index) : s, heads = new Map<string, string>();
  for (const l of top.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) { const m = /^([\w-]+):\s*(.*)$/.exec(l); if (m && !heads.has(m[1]!.toLowerCase())) heads.set(m[1]!.toLowerCase(), m[2]!); }
  return { heads, body: at ? s.slice(at.index + at[0].length) : "" };
}
const param = (h: string, name: string): string => { const m = new RegExp(`\\b${name}\\*?(?:0\\*?)?=(?:"([^"]*)"|([^;\\s]*))`, "i").exec(h), v = m?.[1] ?? m?.[2] ?? ""; const star = /^([\w-]+)'[^']*'(.*)$/.exec(v); if (star) try { return decodeURIComponent(star[2]!); } catch { return star[2]!; } return heading(v); };

function readEml(bytes: Uint8Array): Mail {
  // Some programs put a line of their own in front.
  const top = split(latin.decode(bytes).replace(/^(?:From |>From )[^\n]*\n/, "").replace(/^\s+/, "")), head = (n: string) => { const v = top.heads.get(n) ?? ""; return /[\x80-\xff]/.test(v) ? decode(raw(v), "utf-8") : heading(v); }, mail: Mail = { subject: head("subject"), from: head("from"), to: head("to"), cc: head("cc"), date: head("date"), html: "", text: "", files: [] }, inside = new Map<string, string>();
  const take = (p: Part, deep: number): void => {
    const type = p.heads.get("content-type") ?? "text/plain", kind = type.split(";")[0]!.trim().toLowerCase(), how = (p.heads.get("content-transfer-encoding") ?? "").trim().toLowerCase(), place = p.heads.get("content-disposition") ?? "", name = param(place, "filename") || param(type, "name");
    if (kind.startsWith("multipart/") && deep < 12) {
      const edge = /boundary="?([^";\r\n]+)"?/i.exec(type)?.[1]?.trim();
      if (edge) for (const q of p.body.split(new RegExp(`(?:^|\\r?\\n)--${edge.replace(/[^\w]/g, "\\$&")}(?:--)?[ \\t]*(?=\\r?\\n|$)`)).slice(1)) if (q.trim()) take(split(q.replace(/^\r?\n/, "")), deep + 1);
      return;
    }
    const data = (): Uint8Array => (how === "base64" ? from64(p.body) : how === "quoted-printable" ? quoted(p.body) : raw(p.body)), id = /<([^>]+)>/.exec(p.heads.get("content-id") ?? "")?.[1];
    if (/^attachment/i.test(place) || (name && !kind.startsWith("text/") && !id)) { mail.files.push(name || "Attachment"); return; }
    if (kind === "message/rfc822") { mail.files.push(heading(split(p.body).heads.get("subject") ?? "") || "A letter"); return; }
    if (kind === "text/html" && !mail.html) mail.html = decode(data(), param(type, "charset"));
    else if (kind.startsWith("text/") && !mail.text && kind !== "text/html" && kind !== "text/calendar") mail.text = decode(data(), param(type, "charset"));
    else if (id && kind.startsWith("image/") && p.body.length < 8e6) { const b = data(); let s = ""; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); inside.set(id, `data:${kind};base64,${s}`); }
    else if (name) mail.files.push(name);
  };
  take(top, 0);
  mail.html = mail.html.replace(/(["'(])cid:([^"')\s]+)/gi, (all, q: string, id: string) => (inside.has(id) ? q + inside.get(id)! : all));
  return mail;
}

/** Outlook says in which alphabet it wrote by a number that comes from Windows. */
const alphabet = (page: number): string => ({ 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5", 20866: "koi8-r", 50220: "iso-2022-jp", 65001: "utf-8" })[page] ?? (page >= 28591 && page <= 28605 ? `iso-8859-${page - 28590}` : page >= 1250 && page <= 1258 ? `windows-${page}` : "windows-1252");
function readMsg(bytes: Uint8Array): Mail {
  const box = new Box(bytes), facts = box.stream("__properties_version1.0", true), v = facts && new DataView(facts.buffer, facts.byteOffset, facts.byteLength);
  const fact = (id: number, type: number): bigint | null => { if (v) for (let p = 32; p + 16 <= v.byteLength; p += 16) if (v.getUint16(p, true) === type && v.getUint16(p + 2, true) === id) return v.getBigUint64(p + 8, true); return null; };
  const page = alphabet(Number((fact(0x3ffd, 3) ?? fact(0x3fde, 3) ?? 1252n) & 0xffffffffn)), bin = (id: string) => box.stream(`__substg1.0_${id}0102`, true), say = (id: string): string => { const u = box.stream(`__substg1.0_${id}001F`, true); if (u) return new TextDecoder("utf-16le").decode(u).replace(/\0+$/, ""); const a = box.stream(`__substg1.0_${id}001E`, true); return a ? decode(a, page).replace(/\0+$/, "") : ""; };
  const sent = fact(0x0039, 0x40) ?? fact(0x0e06, 0x40), html = bin("1013"), name = say("0C1A"), at = say("5D01") || say("0C1F");
  return { subject: say("0037"), from: at.includes("@") && at !== name ? `${name} <${at}>`.trim() : name || at, to: say("0E04"), cc: say("0E03"), date: sent ? new Date(Number(sent / 10_000n) - 11_644_473_600_000).toUTCString() : "", html: html ? decode(html, /charset="?([\w-]+)/i.exec(latin.decode(html.subarray(0, 2000)))?.[1] ?? "utf-8") : say("1013"), text: say("1000"), files: [] };
}

/** Whether a web page has nothing in it to read. Goes through it once, whatever is left open. */
function blank(html: string): boolean {
  const next = /<(style|title)|<|(?:&nbsp;|\s)+/giy, never = new Set<string>();
  for (let i = 0; i < html.length; ) {
    next.lastIndex = i;
    const m = next.exec(html);
    if (!m) return false;
    i = next.lastIndex;
    if (m[0][0] !== "<") continue;
    const name = m[1]?.toLowerCase();
    if (name && !never.has(name)) { const end = new RegExp(`</${name}>`, "gi"); end.lastIndex = i; if (end.test(html)) { i = end.lastIndex; continue; } never.add(name); }
    i = html.indexOf(">", m.index) + 1;
    if (!i) return false;
  }
  return true;
}
export function readMail(bytes: Uint8Array): Mail {
  const m = isOle(bytes) ? readMsg(bytes) : readEml(bytes);
  // Some carry an empty web page next to the words themselves.
  if (m.text.trim() && !/<img/i.test(m.html) && blank(m.html)) m.html = "";
  if (!m.subject && !m.from && !m.text.trim() && !m.html.trim()) throw new Error("There is no letter in it.");
  return m;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** A page without what goes around it. Behind the last ">" there is no tag to look for. */
const naked = (html: string): string => { const end = html.lastIndexOf(">") + 1; return html.slice(0, end).replace(/<!doctype[^>]*>|<\/?(html|body)\b[^>]*>/gi, "") + html.slice(end); };
/** The letter as a page: who wrote it to whom, and then what it says, the way it was written. */
export function mailHtml(m: Mail): string {
  const d = new Date(m.date), when = m.date && !Number.isNaN(+d) ? d.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" }) : m.date, row = (a: string, b: string) => (b.trim() ? `<div style="margin-top:3px"><span style="color:#5a717b;display:inline-block;width:52px">${a}</span>${esc(b)}</div>` : "");
  const body = m.html.trim() ? naked(m.html) : `<div style="white-space:pre-wrap">${esc(m.text.replace(/\r\n?/g, "\n").trim())}</div>`;
  return `<!doctype html><html><body style="margin:0;padding:64px 72px;font:15px/1.5 Arial,Helvetica,'Liberation Sans',sans-serif;color:#111;overflow-wrap:anywhere"><div style="font-size:13.5px;border-bottom:1px solid #b8c6cc;padding-bottom:16px;margin-bottom:22px"><div style="font-size:21px;font-weight:bold;line-height:1.25;margin-bottom:10px">${esc(m.subject || "No subject")}</div>${row("From", m.from)}${row("To", m.to)}${row("Copy", m.cc)}${row("Date", when)}${m.files.length ? row("With", m.files.join(", ")) : ""}</div>${body}</body></html>`;
}
export const mailText = (m: Mail, plain: (html: string) => string): string => [m.subject, m.from, m.to, m.cc, ...m.files, m.text.trim() || plain(m.html)].filter(Boolean).join("\n");

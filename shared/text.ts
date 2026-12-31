// Plain text files come in several encodings. Whatever a file came in, it goes back out the same way.

export interface TextFile { text: string; encode(text: string): Uint8Array<ArrayBuffer> }

/** The first part of a long file, cut where a line ends if there is one nearby, and never inside a letter. */
export function startOf(bytes: Uint8Array, most: number): Uint8Array {
  if (bytes.length <= most) return bytes;
  let i = bytes.lastIndexOf(10, most);
  if (i < most / 2) for (i = most; i > 0 && (bytes[i]! & 0xc0) === 0x80; i--);
  return bytes.subarray(0, i);
}

const bytesOf = (n: number[], rest: Uint8Array): Uint8Array<ArrayBuffer> => { const out = new Uint8Array(n.length + rest.length); out.set(n); out.set(rest, n.length); return out; };

export function readText(bytes: Uint8Array): TextFile {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
  let raw: string, back: (s: string) => Uint8Array<ArrayBuffer>;
  if (wide) {
    raw = new TextDecoder(wide).decode(bytes);
    back = (s) => {
      const out = new Uint8Array(2 + s.length * 2), v = new DataView(out.buffer), little = wide === "utf-16le";
      v.setUint16(0, 0xfeff, little);
      for (let i = 0; i < s.length; i++) v.setUint16(2 + i * 2, s.charCodeAt(i), little);
      return out;
    };
  } else {
    const mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    back = (s) => bytesOf(mark ? [0xef, 0xbb, 0xbf] : [], new TextEncoder().encode(s));
    try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch {
      // An old Windows file. It goes back the same way, unless something new in it needs more letters.
      const old = new TextDecoder("windows-1252"), table = new Map(Array.from({ length: 256 }, (_, i) => [old.decode(new Uint8Array([i])), i]));
      raw = old.decode(bytes);
      back = (s) => { const n = Array.from(s, (c) => table.get(c)); return n.includes(undefined) ? bytesOf([], new TextEncoder().encode(s)) : new Uint8Array(n as number[]); };
    }
  }
  const crlf = /\r\n/.test(raw);
  return { text: raw.replace(/\r\n?/g, "\n"), encode: (s) => back(crlf ? s.replace(/\n/g, "\r\n") : s) };
}

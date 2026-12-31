import engine from "./engine.wasm";
// One engine per request would be safest; one per isolate is quicker, and it is thrown away after any trap.
let e = null;
const open = () => { e = new WebAssembly.Instance(engine, {}).exports; e.__wasm_call_ctors?.(); return e; };
export default {
  async fetch(request) {
    const data = new Uint8Array(await request.arrayBuffer()), x = e ?? open(), room = 4_000_000;
    const a = x.blood_alloc(data.length, 16) >>> 0, b = x.blood_alloc(room, 16) >>> 0;
    if (!a || !b) return new Response("no room", { status: 500 });
    new Uint8Array(x.memory.buffer).set(data, a);
    try {
      const n = x.wall_word(a, data.length, b, room) >>> 0;
      if (n >= 4_000_000_000) return new Response(`reason ${n - 4_000_000_000}`, { status: 422 });
      const text = new Uint8Array(x.memory.buffer).slice(b, b + n);
      x.blood_free(a, data.length); x.blood_free(b, room);
      return new Response(text, { headers: { "x-memory": String(x.memory.buffer.byteLength) } });
    } catch (err) { e = null; return new Response(String(err), { status: 500 }); }
  },
};

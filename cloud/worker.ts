// The cloud half on Cloudflare: each wall is a Durable Object with its own SQLite, the documents lie in R2.
import { DurableObject } from "cloudflare:workers";
import { clear, type Host, type Question, serve } from "./api.ts";
import { Room as Wall, type Sql } from "./room.ts";

const DAY = 86_400_000, MAKES_LOOSE = new Set<Question>(["claim", "commit", "remove"]);
const drop = (files: R2Bucket): Host["files"]["drop"] => (names) => files.delete(names);

export class Room extends DurableObject<Env> {
  private wall: Wall;
  /** It will be cleared up within a day. */
  private due = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.wall = new Wall(ctx.storage.sql as unknown as Sql, (text) => { for (const ws of ctx.getWebSockets()) try { ws.send(text); } catch { /* it is closing */ } });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  async ask(wall: string, what: Question, given: unknown[]): Promise<unknown> {
    this.wall.called(wall);
    const answer = (this.wall[what] as (...a: unknown[]) => unknown)(...given);
    if (MAKES_LOOSE.has(what) && !this.due) { this.due = true; if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + DAY); }
    return answer;
  }
  /** A day after something changed. If it is switched on, it goes on every day for as long as there is something to clear away. */
  async alarm(): Promise<void> {
    this.due = false;
    const name = this.wall.called() || this.ctx.id.name, on = this.env.WALL_CLEARING === "yes";
    if (!name) { console.error(JSON.stringify({ clearing: "not done", error: "This room doesn't know which wall it is." })); return; }
    try { await clear(name, this.wall, drop(this.env.FILES), on); }
    finally { if (on && this.wall.untidy()) { this.due = true; await this.ctx.storage.setAlarm(Date.now() + DAY); } }
  }

  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(this.wall.hello());
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(): void {}
  webSocketClose(ws: WebSocket, code: number): void { ws.close(code === 1005 || code === 1006 ? 1000 : code); }
}

export default {
  fetch(request, env, ctx): Promise<Response> {
    const rooms = ctx.exports.Room;
    const host: Host = {
      key: env.WALL_KEY, lockKey: env.LOCK_KEY,
      files: {
        get: (name) => env.FILES.get(name),
        has: async (name) => !!(await env.FILES.head(name)),
        // R2 checks the hash and refuses a damaged upload.
        async put(name, body, hash) { try { await env.FILES.put(name, body ?? new Uint8Array(), { sha256: hash }); return true; } catch (e) { if (/checksum|sha-?256|hash|digest/i.test(String(e))) return false; throw e; } },
        drop: drop(env.FILES),
      },
      ask: ((wall: string, what: Question, ...given: unknown[]) => rooms.getByName(wall).ask(wall, what, given)) as Host["ask"],
      listen: (r, wall) => rooms.getByName(wall).fetch(r),
      // A body of a known length has to say so here, or its length doesn't travel with it.
      pass: (url, init, size) => { const pipe = new FixedLengthStream(size); void init.body.pipeTo(pipe.writable).catch(() => {}); return fetch(url, { ...init, body: pipe.readable }); },
    };
    return serve(request, host);
  },
} satisfies ExportedHandler<Env>;

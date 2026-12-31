import type { Room } from "./room.ts";
declare global {
  interface Env { FILES: R2Bucket; WALL_KEY: string }
  namespace Cloudflare { interface GlobalProps { mainModule: { Room: typeof Room; default: ExportedHandler<Env> }; durableNamespaces: "Room" } }
}

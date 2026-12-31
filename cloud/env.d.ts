import type { Room } from "./worker.ts";
declare global {
  interface Env { FILES: R2Bucket; WALL_KEY: string; LOCK_KEY?: string; /** "yes" deletes contents that nothing uses any more. Otherwise they are only counted. */ WALL_CLEARING?: string }
  namespace Cloudflare { interface GlobalProps { mainModule: { Room: typeof Room; default: ExportedHandler<Env> }; durableNamespaces: "Room" } }
}

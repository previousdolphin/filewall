import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./cloud/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "filewall",
    entrypoint,
    compatibilityDate: "2026-12-17",
    observability: { enabled: true },
    // Everything under /api is code. The rest is the web app's files, which cost nothing to serve.
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
    env: {
      FILES: bindings.r2({ name: "filewall-files" }),
      WALL_KEY: bindings.secret(),
      LOCK_KEY: bindings.secret(),
    },
    exports: { Room: exports.durableObject({ storage: "sqlite" }) },
  },
});

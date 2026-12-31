// The web app and its Worker. The desktop window is built by vite.desktop.config.ts.
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), cloudflare()],
  worker: { format: "es" }, build: { target: "es2023", chunkSizeWarningLimit: 4000 },
  // The page and the packaged apps aren't part of it. Without this, saving one of them reloads a wall that is open.
  server: { port: 5178, strictPort: true, host: "127.0.0.1", watch: { ignored: ["**/site/**", "**/dist-desktop/**", "**/app/**", "**/test/**", "**/*.md"] } },
});

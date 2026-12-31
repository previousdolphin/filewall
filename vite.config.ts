// The web app and its Worker. The desktop window is built by vite.desktop.config.ts.
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), cloudflare()],
  build: { target: "es2023", chunkSizeWarningLimit: 4000 },
  server: { port: 5178, strictPort: true, host: "127.0.0.1" },
});

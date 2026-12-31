// The web app alone, for a server that isn't Cloudflare's. The files are the same as in vite.config.ts.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [react()], worker: { format: "es" }, build: { target: "es2023", chunkSizeWarningLimit: 4000, outDir: "dist-server/client", emptyOutDir: true } });

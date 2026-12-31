// The same wall, built to run from the desktop app's own files.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Icons and the like are for the web app's page; the desktop app brings its own.
  plugins: [react(), { name: "no-web-links", transformIndexHtml: { order: "pre", handler: (html) => html.replace(/\s*<link [^>]*>/g, "") } }],
  base: "./",
  publicDir: false,
  worker: { format: "es" }, build: { outDir: "dist-desktop/wall", emptyOutDir: true, target: "chrome140", chunkSizeWarningLimit: 4000 },
  server: { port: 5179, strictPort: true, host: "127.0.0.1" },
});

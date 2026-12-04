import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The built page is committed under site/desk/ and served by Cloudflare Pages as static files.
// It reads its data from ../data/desk/, which the weekday job rewrites.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  // In development the committed site folder is served as-is, so /data/desk/*.json resolves.
  publicDir: command === "serve" ? "../site" : false,
  base: "./",
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: { outDir: "../site/desk", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { fs: { allow: [".."] } },
}));

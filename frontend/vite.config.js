import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Keep the default local backend on :5000; parallel UI workstreams can point
// the Vite proxy at their own throwaway backend with VITE_API_TARGET.
const BACKEND = process.env.VITE_API_TARGET || "http://127.0.0.1:5000";

export default defineConfig({
  plugins: [
    react(),
    {
      // Flask fills the production head. Keep template tokens out of the
      // development page so its viewport measurements match production.
      name: "local-page-head",
      apply: "serve",
      transformIndexHtml(html) {
        return html
          .replace("{{ROBOTS_META}}", '<meta name="robots" content="noindex,nofollow" />')
          .replace("{{PAGE_TITLE}}", "8image")
          .replace(/\{\{[A-Z_]+\}\}/g, "");
      },
    },
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    // The editor/agent tooling can leave short-lived *.tmpdir folders beside
    // source files while saving. Watching those on Windows can crash chokidar
    // with EBUSY and take the dev server down, so ignore them explicitly.
    watch: {
      ignored: ["**/node_modules/**", "**/.git/**", "**/*.tmpdir/**", "**/*.tmp/**"],
    },
    proxy: {
      "/api": BACKEND,
      "/heartbeat": BACKEND,
      "/bye": BACKEND,
      "/client-log": BACKEND,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (
            id.includes("node_modules/motion/") ||
            id.includes("node_modules/framer-motion/") ||
            id.includes("node_modules/motion-dom/") ||
            id.includes("node_modules/motion-utils/")
          ) {
            return "motion";
          }
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/scheduler/")
          ) {
            return "react-vendor";
          }
          return undefined;
        },
      },
    },
  },
});

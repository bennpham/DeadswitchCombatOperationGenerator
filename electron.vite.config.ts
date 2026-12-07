import { fileURLToPath } from "node:url";
import { defineConfig } from "electron-vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Builds into dist/ (out/ is where the CLI writes generated ops).
export default defineConfig({
  main: {
    build: {
      outDir: here("dist/main"),
      rollupOptions: { input: here("app/main/index.ts") },
    },
  },
  preload: {
    build: {
      outDir: here("dist/preload"),
      // A sandboxed preload must be CommonJS; .cjs because package.json says "type": "module".
      rollupOptions: { input: here("app/preload/index.ts"), output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    root: here("app/renderer"),
    build: {
      outDir: here("dist/renderer"),
      rollupOptions: { input: here("app/renderer/index.html") },
    },
  },
});

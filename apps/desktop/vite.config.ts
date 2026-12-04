import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
// @ts-expect-error type error without @types/node package
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const monacoPackages = Object.keys(pkg.dependencies).filter(
  (name) => name.startsWith("@codingame/") || name === "monaco-editor" || name === "vscode",
);

export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },

  // monaco-vscode-api charge workers et assets via `new URL(..., import.meta.url)` :
  // ces paquets ne doivent pas être pré-optimisés (les chemins relatifs seraient cassés).
  optimizeDeps: { exclude: monacoPackages },
  worker: { format: "es" as const },

  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
}));

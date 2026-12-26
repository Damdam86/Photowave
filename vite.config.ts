import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { readFileSync } from "fs";

const pkg = JSON.parse(readFileSync("./package.json", "utf8"));

// https://vitejs.dev/config/
export default defineConfig(() => ({
  base: "./", // Use relative paths for Electron
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    host: "localhost",
    port: 8080,
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      external: (id) => {
        // Externalize Node.js specific modules that should only run in Electron
        if (id.includes('better-sqlite3') || 
            id.includes('chokidar') || 
            id.endsWith('/database.ts') ||
            id.endsWith('/fileWatcher.ts') ||
            id.endsWith('/thumbnailCache.ts')) {
          console.log('Externalizing:', id);
          return true;
        }
        return false;
      }
    }
  }
}));

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { cpSync, readFileSync } from "fs";

const pkg = JSON.parse(readFileSync("./package.json", "utf8"));

// Affichage des PDF : pdf.js va chercher ces fichiers à côté de l'application (décodeurs d'images d'archives, polices, encodages), sans réseau.
const pdfAssets = {
  name: "pdf-assets",
  closeBundle() {
    for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
      cpSync(`node_modules/pdfjs-dist/${dir}`, `dist/pdfjs/${dir}`, { recursive: true, filter: (f) => !/quickjs|nowasm/i.test(f) });
    }
    cpSync("node_modules/pdfjs-dist/LICENSE", "dist/pdfjs/LICENSE");
  },
};

// https://vitejs.dev/config/
export default defineConfig(() => ({
  base: "./", // Use relative paths for Electron
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    host: "localhost",
    port: 8080,
  },
  plugins: [react(), pdfAssets],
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

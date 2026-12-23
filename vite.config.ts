import { defineConfig } from "vite";

/**
 * A versão vem do `package.json` (npm define `npm_package_version` ao rodar
 * `npm run build` / `npm run dev`). Assim o rodapé da central, a janela de
 * status e o manifest não ficam desatualizados entre si.
 */
declare const process: { env: Record<string, string | undefined> };
const version = process.env.npm_package_version ?? "0.0.0";

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  server: {
    cors: { origin: ["https://www.owlbear.rodeo", "https://owlbear.rodeo"] },
  },
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        background: "background.html",
        hud: "hud.html",
        status: "status.html",
      },
    },
  },
});

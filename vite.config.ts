import { defineConfig } from "vite";

export default defineConfig({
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

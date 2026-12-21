// ─── Entrada da action popover: Central do Mestre ou HUD do jogador ────────
import "./styles.css";
import { renderGM } from "./gm";
import { renderHUD } from "./hud";
import { setActionSize } from "./obr";
import { S, init, subscribe } from "./store";

const app = document.getElementById("app")!;

async function boot(): Promise<void> {
  app.innerHTML = `<div class="boot">Inicializando o Sistema…</div>`;
  await init();
  void setActionSize(980, 720);

  const render = (): void => {
    document.documentElement.style.setProperty("--sys", S.room.cfg.color || "#00e5ff");
    if (S.role === "GM") renderGM(app);
    else renderHUD(app);
  };
  render();
  subscribe(render);
}

void boot();

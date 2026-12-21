// ─── Página da janela holográfica (popover) ─────────────────────────────────
// Resolve a janela por id (janelas persistentes da sala) ou por chave local
// (janelas efêmeras: level-up, conquistas, missões concluídas).
import "./styles.css";
import { NS, ROOM_KEY, defaultRoom } from "./config";
import { closePopover, getRoomMeta, onRoomMeta, ready, setPopoverSize } from "./obr";
import type { ActiveWindow } from "./types";
import { esc, fmtBody } from "./util";

const params = new URLSearchParams(location.search);
const winId = params.get("id");
const localId = params.get("local");
const pid = params.get("pid") ?? "";

const app = document.getElementById("app")!;

interface LocalWin {
  title: string;
  body: string;
  color: string;
  ts: number;
}

function loadLocal(): LocalWin | null {
  if (!localId) return null;
  try {
    const raw = localStorage.getItem(`${NS}/localwin/${localId}`);
    return raw ? (JSON.parse(raw) as LocalWin) : null;
  } catch {
    return null;
  }
}

async function boot(): Promise<void> {
  await ready();

  let win: ActiveWindow | null = null;
  const local = loadLocal();

  if (winId) {
    const meta = await getRoomMeta();
    const room = { ...defaultRoom(), ...((meta[ROOM_KEY] as Partial<typeof defaultRoom>) ?? {}) };
    win = (room.activeWin ?? []).find((w) => w.id === winId) ?? null;
  }

  const title = local?.title ?? win?.title ?? "SISTEMA";
  const body = local?.body ?? win?.body ?? "Esta janela foi encerrada.";
  const color = local?.color ?? win?.color ?? "#00e5ff";
  document.documentElement.style.setProperty("--sys", color);

  let minimized = false;
  let ttlLeft = win?.ttl ?? 0;

  const render = (): void => {
    app.innerHTML = `
      <div class="holo">
        <div class="holo-head">
          <span class="holo-title">${esc(title)}</span>
          <button class="holo-btn" id="btn-min" title="Minimizar/expandir">${minimized ? "▢" : "▁"}</button>
          <button class="holo-btn close" id="btn-close" title="Fechar">✕</button>
        </div>
        ${minimized ? "" : `<div class="holo-body">${fmtBody(body)}</div>`}
        <div class="holo-foot"><span>${esc(title)}</span><span id="ttl">${ttlLeft > 0 ? `Expira em ${ttlLeft}s` : ""}</span></div>
      </div>`;

    document.getElementById("btn-min")!.onclick = () => {
      minimized = !minimized;
      void setPopoverSize(pid, 440, minimized ? 92 : 320);
      render();
    };
    document.getElementById("btn-close")!.onclick = () => void closePopover(pid);
  };
  render();

  if (ttlLeft > 0) {
    const timer = setInterval(() => {
      ttlLeft -= 1;
      const el = document.getElementById("ttl");
      if (el) el.textContent = ttlLeft > 0 ? `Expira em ${ttlLeft}s` : "";
      if (ttlLeft <= 0) {
        clearInterval(timer);
        void closePopover(pid);
      }
    }, 1000);
  }

  // Fecha automaticamente quando o Mestre encerra a janela na sala.
  if (winId) {
    onRoomMeta((meta) => {
      const room = (meta[ROOM_KEY] as { activeWin?: ActiveWindow[] } | undefined) ?? {};
      const list = Array.isArray(room.activeWin) ? room.activeWin : [];
      if (!list.some((w) => w.id === winId)) {
        void closePopover(pid);
      }
    });
  }
}

void boot();

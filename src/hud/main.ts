import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { BROADCAST_CHANNEL, ROOM_KEY, type RoomState, type SystemNotice, type SystemWindow, type SystemBroadcast } from "../shared/types";
import "./style.css";

const root = document.querySelector<HTMLDivElement>("#hud-root")!;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);
let currentPlayerId = "";
let latestState: RoomState = { schemaVersion: 2, windows: [], characterSheets: [], missions: [], achievements: [], conditions: [], inventory: [], history: [], updatedAt: 0 };
const closedWindows = new Set<string>();
const minimizedWindows = new Set<string>();
const windowPositions = new Map<string, { x: number; y: number }>();
const windowVersions = new Map<string, string>();

function visibleToPlayer(item: SystemWindow): boolean {
  return item.recipients === "all" || item.recipientIds.includes(currentPlayerId);
}

function renderNotice(notice: SystemNotice): void {
  const node = document.createElement("article");
  node.className = `system-notice notice-${notice.kind.toLowerCase()}`;
  node.innerHTML = `<div class="notice-mark">${notice.kind === "WARNING" ? "!" : notice.kind === "REWARD" ? "✦" : notice.kind === "MISSION" ? "◆" : "i"}</div><div class="notice-copy"><strong>${escapeHtml(notice.title)}</strong><span>${escapeHtml(notice.message)}</span></div>`;
  root.append(node);
  window.setTimeout(() => {
    node.classList.add("leaving");
    window.setTimeout(() => node.remove(), 350);
  }, Math.max(1500, Math.min(notice.duration, 30000)));
}

function render(state: RoomState): void {
  latestState = state;
  for (const item of state.windows) {
    const signature = JSON.stringify(item);
    const previousSignature = windowVersions.get(item.id);
    if (previousSignature === undefined) {
      if (item.minimizedByDefault) minimizedWindows.add(item.id);
    } else if (previousSignature !== signature) {
      // Uma edição feita pelo mestre reapresenta a janela que o jogador havia fechado.
      closedWindows.delete(item.id);
      minimizedWindows.delete(item.id);
    }
    windowVersions.set(item.id, signature);
  }
  const windows = state.windows.filter((item) => visibleToPlayer(item) && !closedWindows.has(item.id));
  const cards = windows.map((item, index) => {
    const minimized = minimizedWindows.has(item.id);
    const controls = `<div class="window-controls"><button type="button" class="window-control" data-minimize="${escapeHtml(item.id)}" aria-label="${minimized ? "Expandir" : "Minimizar"}" title="${minimized ? "Expandir" : "Minimizar"}">${minimized ? "＋" : "－"}</button>${item.closable ? `<button type="button" class="window-control close-control" data-close="${escapeHtml(item.id)}" aria-label="Fechar" title="Fechar">×</button>` : ""}</div>`;
    const position = windowPositions.get(item.id);
    const positionStyle = position ? `left:${position.x}px;top:${position.y}px;right:auto;` : `right:26px;top:${26 + index * 18}px;`;
    return `<article class="system-window theme-${escapeHtml(item.theme)} ${item.pinned ? "is-pinned" : ""} ${minimized ? "is-minimized" : ""}" data-window="${escapeHtml(item.id)}" style="${positionStyle}">
      <div class="window-frame"><div class="window-topline"></div>
        <header class="window-header" data-drag-handle="${escapeHtml(item.id)}"><span class="window-kicker">◈ SYSTEM INTERFACE</span>${controls}</header>
        <div class="window-content"><div class="window-category">${escapeHtml(item.category)}</div><h2>${escapeHtml(item.title)}</h2><div class="window-body">${escapeHtml(item.body)}</div>
        ${(item.difficulty || item.deadline) ? `<div class="window-meta">${item.difficulty ? `<span>DIFICULDADE: ${escapeHtml(item.difficulty)}</span>` : ""}${item.deadline ? `<span>PRAZO: ${escapeHtml(item.deadline)}</span>` : ""}</div>` : ""}</div>
        <div class="window-bottomline"></div></div></article>`;
  }).join("");

  root.querySelector("#window-stack")?.remove();
  const stack = document.createElement("section");
  stack.id = "window-stack";
  stack.innerHTML = cards;
  root.prepend(stack);
  bindWindowControls();
}

function bindWindowControls(): void {
  root.querySelectorAll<HTMLButtonElement>("[data-minimize]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const id = button.dataset.minimize!;
      if (minimizedWindows.has(id)) minimizedWindows.delete(id);
      else minimizedWindows.add(id);
      render(latestState);
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-close]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const id = button.dataset.close!;
      closedWindows.add(id);
      render(latestState);
    });
  });

  root.querySelectorAll<HTMLElement>("[data-drag-handle]").forEach((handle) => {
    handle.addEventListener("pointerdown", (event) => {
      if ((event.target as HTMLElement).closest("button")) return;
      const id = handle.dataset.dragHandle!;
      const card = handle.closest<HTMLElement>(".system-window");
      if (!card) return;
      const rect = card.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const originX = rect.left;
      const originY = rect.top;
      handle.setPointerCapture(event.pointerId);
      const move = (moveEvent: PointerEvent) => {
        const x = Math.max(0, Math.min(window.innerWidth - card.offsetWidth, originX + moveEvent.clientX - startX));
        const y = Math.max(0, Math.min(window.innerHeight - 48, originY + moveEvent.clientY - startY));
        card.style.left = `${x}px`;
        card.style.top = `${y}px`;
        card.style.right = "auto";
        windowPositions.set(id, { x, y });
      };
      const stop = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", stop);
        handle.removeEventListener("pointercancel", stop);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", stop);
      handle.addEventListener("pointercancel", stop);
    });
  });
}

OBR.onReady(() => {
  void (async () => {
    currentPlayerId = await OBR.player.getId();
    latestState = await readRoomState();
    render(latestState);

    OBR.room.onMetadataChange((metadata: Record<string, unknown>) => {
      const next = metadata[ROOM_KEY] as RoomState | undefined;
      if (next && Array.isArray(next.windows)) {
        const activeIds = new Set(next.windows.map((item) => item.id));
        for (const id of closedWindows) if (!activeIds.has(id)) closedWindows.delete(id);
        for (const id of minimizedWindows) if (!activeIds.has(id)) minimizedWindows.delete(id);
        for (const id of windowVersions.keys()) if (!activeIds.has(id)) windowVersions.delete(id);
        render(next);
      }
    });

    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event: { data: unknown }) => {
      const message = event.data as SystemBroadcast | SystemNotice;
      // Compatibilidade com notificações rápidas emitidas pelas versões 2.0.x.
      if (message && "type" in message) {
        if (message.type === "NOTICE") { renderNotice(message.notice); return; }
        if (message.type === "WINDOW_UPSERT") {
          const item = message.window;
          if (!item || typeof item.id !== "string" || typeof item.title !== "string") return;
          const exists = latestState.windows.some(w => w.id === item.id);
          latestState = { ...latestState, windows: exists ? latestState.windows.map(w => w.id === item.id ? item : w) : [...latestState.windows, item] };
          closedWindows.delete(item.id); minimizedWindows.delete(item.id); windowVersions.set(item.id, JSON.stringify(item));
          render(latestState); return;
        }
        if (message.type === "WINDOW_DELETE") {
          latestState = { ...latestState, windows: latestState.windows.filter(w => w.id !== message.windowId) };
          closedWindows.delete(message.windowId); minimizedWindows.delete(message.windowId); windowVersions.delete(message.windowId);
          render(latestState); return;
        }
      }
      const legacyNotice = message as SystemNotice;
      if (!legacyNotice || typeof legacyNotice.title !== "string" || typeof legacyNotice.message !== "string" || typeof legacyNotice.duration !== "number") return;
      renderNotice(legacyNotice);
    });
  })().catch((error) => console.error("Sistema HUD:", error));
});

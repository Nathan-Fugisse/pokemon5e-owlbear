import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { BROADCAST_CHANNEL, ROOM_KEY, type RoomState, type SystemNotice, type SystemWindow, type SystemBroadcast } from "../shared/types";
import "./style.css";

const root = document.querySelector<HTMLDivElement>("#hud-root")!;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);
let currentPlayerId = "";
let closedWindowIds = new Set<string>();
const windowTimers = new Map<string, number>();
const closedStorageKey = () => `sistema-owlbear:closed-windows:${currentPlayerId}`;
function loadClosedWindows(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(closedStorageKey()) || "[]");
    closedWindowIds = new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []);
  } catch { closedWindowIds = new Set(); }
}
function saveClosedWindows(): void {
  try { localStorage.setItem(closedStorageKey(), JSON.stringify([...closedWindowIds])); }
  catch (error) { console.warn("Não foi possível salvar as abas fechadas:", error); }
}
let latestState: RoomState = { schemaVersion: 2, windows: [], characterSheets: [], missions: [], achievements: [], conditions: [], inventory: [], history: [], updatedAt: 0 };

function visibleToPlayer(item: SystemWindow): boolean {
  return item.recipients === "all" || item.recipientIds.includes(currentPlayerId);
}

function renderNotice(notice: SystemNotice): void {
  if (!notice || typeof notice.title !== "string" || typeof notice.message !== "string") return;
  const node = document.createElement("article");
  node.className = `system-notice notice-${String(notice.kind).toLowerCase()}`;
  node.innerHTML = `<div class="notice-mark">${notice.kind === "WARNING" ? "!" : notice.kind === "REWARD" ? "✦" : notice.kind === "MISSION" ? "◆" : "i"}</div><div class="notice-copy"><strong>${escapeHtml(notice.title)}</strong><span>${escapeHtml(notice.message)}</span></div>`;
  root.append(node);
  window.setTimeout(() => {
    node.classList.add("leaving");
    window.setTimeout(() => node.remove(), 350);
  }, Math.max(1500, Math.min(Number(notice.duration) || 7000, 30000)));
}

function closeWindow(id: string): void {
  closedWindowIds.add(id);
  saveClosedWindows();
  const timer = windowTimers.get(id);
  if (timer !== undefined) window.clearTimeout(timer);
  windowTimers.delete(id);
  root.querySelector<HTMLElement>(`[data-window="${CSS.escape(id)}"]`)?.remove();
}

function render(state: RoomState): void {
  latestState = state;
  // Recria os temporizadores com base no instante original de publicação, sem reiniciar a contagem a cada atualização.
  for (const item of state.windows.filter(visibleToPlayer)) {
    if (closedWindowIds.has(item.id) || windowTimers.has(item.id)) continue;
    const seconds = Math.max(1, Math.min(3600, Number(item.durationSeconds) || 7));
    const expiresAt = Number(item.createdAt) + seconds * 1000;
    const remaining = expiresAt - Date.now();
    if (!Number.isFinite(expiresAt) || remaining <= 0) { closedWindowIds.add(item.id); continue; }
    const timer = window.setTimeout(() => closeWindow(item.id), remaining);
    windowTimers.set(item.id, timer);
  }
  saveClosedWindows();
  const activeIds = new Set(state.windows.map(item => item.id));
  for (const [id, timer] of windowTimers) if (!activeIds.has(id)) { window.clearTimeout(timer); windowTimers.delete(id); }
  const cards = state.windows.filter(visibleToPlayer).filter(item => !closedWindowIds.has(item.id) && Date.now() < Number(item.createdAt) + Math.max(1, Math.min(3600, Number(item.durationSeconds) || 7)) * 1000).map((item, index) => `
    <article class="system-window theme-${escapeHtml(item.theme)} ${item.pinned ? "is-pinned" : ""}" data-window="${escapeHtml(item.id)}" style="right:26px;top:${26 + index * 18}px;${/^#[0-9a-fA-F]{6}$/.test(item.customColor || "") ? `--glow:${item.customColor};--panel-a:color-mix(in srgb, ${item.customColor} 82%, #071426);--panel-b:color-mix(in srgb, ${item.customColor} 58%, #020914);--shine:color-mix(in srgb, ${item.customColor} 24%, transparent);` : ""}">
      <div class="window-frame">
        <div class="window-topline"></div>
        <header class="window-header">
          <span class="window-kicker">◈ SYSTEM INTERFACE</span>
          
        </header>
        <div class="window-content">
          <div class="window-category">${escapeHtml(item.category)}</div>
          <h2>${escapeHtml(item.title)}</h2>
          <div class="window-body">${escapeHtml(item.body)}</div>
          ${(item.difficulty || item.deadline) ? `<div class="window-meta">${item.difficulty ? `<span>DIFICULDADE: ${escapeHtml(item.difficulty)}</span>` : ""}${item.deadline ? `<span>PRAZO: ${escapeHtml(item.deadline)}</span>` : ""}</div>` : ""}
        </div>
        <div class="window-bottomline"></div>
      </div>
    </article>`).join("");

  let stack = root.querySelector<HTMLElement>("#window-stack");
  if (!stack) {
    stack = document.createElement("section");
    stack.id = "window-stack";
    root.prepend(stack);
  }
  stack.innerHTML = cards;
  // A HUD modal with disablePointerEvents=true is intentionally click-through.
  // Status is opened from the player extension popover, which receives normal input.
}

// Delegação no elemento raiz: continua funcionando após cada atualização do HUD.
root.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLButtonElement>("[data-close-window]");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  const id = button.dataset.closeWindow;
  if (!id) return;
  closeWindow(id);
}, true);

OBR.onReady(() => {
  void (async () => {
    currentPlayerId = await OBR.player.getId();
    loadClosedWindows();
    latestState = await readRoomState();
    render(latestState);

    OBR.room.onMetadataChange((metadata: Record<string, unknown>) => {
      const next = metadata[ROOM_KEY] as RoomState | undefined;
      if (next && Array.isArray(next.windows)) render(next);
    });

    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event: { data: unknown }) => {
      const message = event.data as SystemBroadcast | SystemNotice;
      if (message && typeof message === "object" && "type" in message) {
        const broadcast = message as SystemBroadcast;
        if (broadcast.type === "NOTICE") {
          renderNotice(broadcast.notice);
          return;
        }
        if (broadcast.type === "WINDOW_UPSERT") {
          const item = broadcast.window;
          if (!item || typeof item.id !== "string" || typeof item.title !== "string") return;
          const exists = latestState.windows.some((window) => window.id === item.id);
          latestState = { ...latestState, windows: exists
            ? latestState.windows.map((window) => window.id === item.id ? item : window)
            : [item, ...latestState.windows] };
          render(latestState);
          return;
        }
        if (broadcast.type === "WINDOW_DELETE") {
          latestState = { ...latestState, windows: latestState.windows.filter((window) => window.id !== broadcast.windowId) };
          render(latestState);
          return;
        }
      }
      const legacyNotice = message as SystemNotice;
      if (legacyNotice && typeof legacyNotice.title === "string" && typeof legacyNotice.message === "string") {
        renderNotice(legacyNotice);
      }
    });
  })().catch((error) => console.error("Sistema HUD:", error));
});

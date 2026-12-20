import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { BROADCAST_CHANNEL, type RoomState, type SystemNotice, type SystemWindow } from "../shared/types";
import "./style.css";

const root = document.querySelector<HTMLDivElement>("#hud-root")!;
const closed = new Set<string>();
const minimized = new Set<string>();
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);
let currentPlayerId = "";
let latestState: RoomState;

function visibleToPlayer(item: SystemWindow): boolean { return item.recipients === "all" || item.recipientIds.includes(currentPlayerId); }
function renderNotice(notice: SystemNotice): void {
  const node = document.createElement("article");
  node.className = `system-notice notice-${notice.kind.toLowerCase()}`;
  node.innerHTML = `<div class="notice-mark">${notice.kind === "WARNING" ? "!" : notice.kind === "REWARD" ? "✦" : notice.kind === "MISSION" ? "◆" : "i"}</div><div class="notice-copy"><strong>${escapeHtml(notice.title)}</strong><span>${escapeHtml(notice.message)}</span></div><button class="notice-close" aria-label="Fechar">×</button>`;
  root.append(node);
  node.querySelector("button")!.addEventListener("click", () => node.remove());
  window.setTimeout(() => { node.classList.add("leaving"); window.setTimeout(() => node.remove(), 350); }, Math.max(1500, notice.duration));
}

function render(state: RoomState): void {
  latestState = state;
  const windows = state.windows.filter(visibleToPlayer).filter((item) => !closed.has(item.id));
  const cards = windows.map((item) => {
    const isMinimized = minimized.has(item.id);
    return `<article class="system-window theme-${item.theme} ${isMinimized ? "is-minimized" : ""} ${item.pinned ? "is-pinned" : ""}" data-window="${item.id}">
      <div class="window-frame"><div class="window-topline"></div><header class="window-header"><span class="window-kicker">◈ SYSTEM INTERFACE</span><div class="window-controls"><button data-minimize="${item.id}" title="${isMinimized ? "Expandir" : "Minimizar"}">${isMinimized ? "□" : "−"}</button>${item.closable ? `<button data-close="${item.id}" title="Fechar">×</button>` : ""}</div></header>
      <div class="window-content"><div class="window-category">${escapeHtml(item.category)}</div><h2>${escapeHtml(item.title)}</h2><div class="window-body">${escapeHtml(item.body).replace(/\n/g, "<br>")}</div>
      ${(item.difficulty || item.deadline) ? `<div class="window-meta">${item.difficulty ? `<span>DIFICULDADE: ${escapeHtml(item.difficulty)}</span>` : ""}${item.deadline ? `<span>PRAZO: ${escapeHtml(item.deadline)}</span>` : ""}</div>` : ""}</div><div class="window-bottomline"></div></div></article>`;
  }).join("");
  root.querySelector("#window-stack")?.remove();
  const stack = document.createElement("section"); stack.id = "window-stack"; stack.innerHTML = cards;
  root.prepend(stack);
  bindWindowControls();
}

function bindWindowControls(): void {
  root.querySelectorAll<HTMLButtonElement>("[data-close]").forEach((button) => button.addEventListener("click", () => { const id = button.dataset.close!; closed.add(id); const item = latestState.windows.find((w) => w.id === id); if (item) render(latestState); }));
  root.querySelectorAll<HTMLButtonElement>("[data-minimize]").forEach((button) => button.addEventListener("click", () => { const id = button.dataset.minimize!; minimized.has(id) ? minimized.delete(id) : minimized.add(id); render(latestState); }));
  root.querySelectorAll<HTMLElement>(".system-window").forEach(makeDraggable);
}

function makeDraggable(card: HTMLElement): void {
  const header = card.querySelector<HTMLElement>(".window-header")!;
  let startX = 0, startY = 0, left = 0, top = 0, dragging = false;
  header.addEventListener("pointerdown", (event: PointerEvent) => {
    if ((event.target as HTMLElement).closest("button")) return;
    dragging = true; startX = event.clientX; startY = event.clientY;
    const rect = card.getBoundingClientRect(); left = rect.left; top = rect.top;
    card.style.position = "fixed"; card.style.left = `${left}px`; card.style.top = `${top}px`; card.style.margin = "0";
    header.setPointerCapture(event.pointerId);
  });
  header.addEventListener("pointermove", (event: PointerEvent) => { if (!dragging) return; card.style.left = `${Math.max(0, Math.min(window.innerWidth - 100, left + event.clientX - startX))}px`; card.style.top = `${Math.max(0, Math.min(window.innerHeight - 50, top + event.clientY - startY))}px`; });
  header.addEventListener("pointerup", () => { dragging = false; });
  header.addEventListener("pointercancel", () => { dragging = false; });
}

OBR.onReady(() => {
  void (async () => {
    currentPlayerId = await OBR.player.getId();
    latestState = await readRoomState();
    render(latestState);
    OBR.room.onMetadataChange((metadata) => {
      const next = metadata["com.projetosistema.owlbear/room-state"] as RoomState | undefined;
      if (next?.schemaVersion === 1) render(next);
    });
    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event) => {
      const notice = event.data as SystemNotice;
      if (!notice || typeof notice.title !== "string" || typeof notice.message !== "string" || typeof notice.duration !== "number") return;
      renderNotice(notice);
    });
  })().catch((error) => console.error("Sistema HUD:", error));
});

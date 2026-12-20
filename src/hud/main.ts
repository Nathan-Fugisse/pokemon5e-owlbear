import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { BROADCAST_CHANNEL, type RoomState, type SystemNotice, type SystemWindow } from "../shared/types";
import "./style.css";

const root = document.querySelector<HTMLDivElement>("#hud-root")!;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[char]);
let currentPlayerId = "";
let latestState: RoomState;

function visibleToPlayer(item: SystemWindow): boolean { return item.recipients === "all" || item.recipientIds.includes(currentPlayerId); }
function renderNotice(notice: SystemNotice): void {
  const node = document.createElement("article");
  node.className = `system-notice notice-${notice.kind.toLowerCase()}`;
  node.innerHTML = `<div class="notice-mark">${notice.kind === "WARNING" ? "!" : notice.kind === "REWARD" ? "✦" : notice.kind === "MISSION" ? "◆" : "i"}</div><div class="notice-copy"><strong>${escapeHtml(notice.title)}</strong><span>${escapeHtml(notice.message)}</span></div>`;
  root.append(node);
  window.setTimeout(() => { node.classList.add("leaving"); window.setTimeout(() => node.remove(), 350); }, Math.max(1500, notice.duration));
}

function render(state: RoomState): void {
  latestState = state;
  const windows = state.windows.filter(visibleToPlayer);
  const cards = windows.map((item) => {
    return `<article class="system-window theme-${item.theme} ${item.pinned ? "is-pinned" : ""}" data-window="${item.id}">
      <div class="window-frame"><div class="window-topline"></div><header class="window-header"><span class="window-kicker">◈ SYSTEM INTERFACE</span></header>
      <div class="window-content"><div class="window-category">${escapeHtml(item.category)}</div><h2>${escapeHtml(item.title)}</h2><div class="window-body">${escapeHtml(item.body).replace(/\n/g, "<br>")}</div>
      ${(item.difficulty || item.deadline) ? `<div class="window-meta">${item.difficulty ? `<span>DIFICULDADE: ${escapeHtml(item.difficulty)}</span>` : ""}${item.deadline ? `<span>PRAZO: ${escapeHtml(item.deadline)}</span>` : ""}</div>` : ""}</div><div class="window-bottomline"></div></div></article>`;
  }).join("");
  root.querySelector("#window-stack")?.remove();
  const stack = document.createElement("section"); stack.id = "window-stack"; stack.innerHTML = cards;
  root.prepend(stack);
  // O modal está em modo click-through para nunca bloquear o tabuleiro.
  // Por isso, os cartões da HUD são deliberadamente apenas informativos.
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

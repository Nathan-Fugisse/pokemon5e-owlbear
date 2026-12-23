import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { escapeHtml } from "../shared/format";
import { noticeExpiresAt, noticeIsVisibleTo, noticeKindGlyph, noticeKindLabel } from "../shared/notices";
import {
  BROADCAST_CHANNEL,
  EMPTY_STATE,
  HUD_ALIVE_CHANNEL,
  ROOM_KEY,
  type RoomState,
  type SystemBroadcast,
  type SystemNotice,
  type SystemWindow,
} from "../shared/types";
import "./style.css";

/** Camadas independentes: janelas temporárias, fichas permanentes e pop-ups. */
const root = document.querySelector<HTMLDivElement>("#hud-root")!;
const windowStack = document.createElement("section");
windowStack.id = "window-stack";
const statusStack = document.createElement("section");
statusStack.id = "status-stack";
const noticeStack = document.createElement("section");
noticeStack.id = "notice-stack";
root.append(windowStack, statusStack, noticeStack);

let playerId = "";
let latestState: RoomState = { ...EMPTY_STATE };

/** Janela fechada/expirada -> instante de referência daquela versão. */
const closedWindows = new Map<string, number>();
const windowTimers = new Map<string, number>();
const activeNotices = new Map<string, HTMLElement>();
let seenNotices = new Set<string>();
let windowSignature = "";
let statusSignature = "";

const CLOSED_KEY = () => `sistema-owlbear:closed-windows:${playerId}`;
const SEEN_KEY = () => `sistema-owlbear:seen-notices:${playerId}`;

function loadClosedWindows(): void {
  closedWindows.clear();
  try {
    const raw = JSON.parse(localStorage.getItem(CLOSED_KEY()) || "[]");
    if (!Array.isArray(raw)) return;
    for (const entry of raw) {
      // Formato atual: [id, createdAt]. Formato antigo (2.2.x): apenas o id.
      if (Array.isArray(entry) && typeof entry[0] === "string") closedWindows.set(entry[0], Number(entry[1]) || 0);
      else if (typeof entry === "string") closedWindows.set(entry, 0);
    }
  } catch {
    closedWindows.clear();
  }
}

function saveClosedWindows(): void {
  try {
    localStorage.setItem(CLOSED_KEY(), JSON.stringify([...closedWindows].slice(-120)));
  } catch (error) {
    console.warn("Sistema: não foi possível salvar as janelas fechadas.", error);
  }
}

function loadSeenNotices(): void {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY()) || "[]");
    seenNotices = new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : []);
  } catch {
    seenNotices = new Set();
  }
}

function saveSeenNotices(): void {
  try {
    localStorage.setItem(SEEN_KEY(), JSON.stringify([...seenNotices].slice(-400)));
  } catch (error) {
    console.warn("Sistema: não foi possível salvar as notificações vistas.", error);
  }
}

function markNoticeSeen(noticeId: string): void {
  if (seenNotices.has(noticeId)) return;
  seenNotices.add(noticeId);
  saveSeenNotices();
}

function visibleToPlayer(item: SystemWindow): boolean {
  return item.recipients === "all" || (Array.isArray(item.recipientIds) && item.recipientIds.includes(playerId));
}

function isPersistent(item: SystemWindow): boolean {
  return item.persistent === true || Number(item.durationSeconds) === 0;
}

function windowDurationMs(item: SystemWindow): number {
  const seconds = Math.max(1, Math.min(3600, Number(item.durationSeconds) || 7));
  return seconds * 1000;
}

/**
 * Uma janela só continua oculta se a versão fechada pelo jogador for a mesma
 * (ou mais nova). Publicar de novo o mesmo ID — como a ficha — volta a exibir.
 */
function isSuppressed(item: SystemWindow): boolean {
  const closedAt = closedWindows.get(item.id);
  if (closedAt === undefined) return false;
  return closedAt >= Number(item.createdAt || 0);
}

function suppress(item: SystemWindow): void {
  closedWindows.set(item.id, Number(item.createdAt || 0));
  saveClosedWindows();
}

function clearTimer(itemId: string): void {
  const timer = windowTimers.get(itemId);
  if (timer !== undefined) window.clearTimeout(timer);
  windowTimers.delete(itemId);
}

function closeWindow(itemId: string, createdAt: number): void {
  closedWindows.set(itemId, createdAt);
  saveClosedWindows();
  clearTimer(itemId);
  windowStack.querySelector<HTMLElement>(`[data-window="${CSS.escape(itemId)}"]`)?.remove();
  statusStack.querySelector<HTMLElement>(`[data-window="${CSS.escape(itemId)}"]`)?.remove();
  windowSignature = "";
  statusSignature = "";
}

/* ------------------------------------------------------------------ */
/* Pop-ups do Sistema (manhwa / Solo Leveling)                         */
/* ------------------------------------------------------------------ */

function createNoticeNode(notice: SystemNotice, remainingMs: number): HTMLElement {
  const kind = String(notice.kind ?? "INFO").toLowerCase();
  const node = document.createElement("article");
  node.className = `system-notice notice-${kind}`;
  node.dataset.notice = notice.id;
  node.dataset.expiresAt = String(Date.now() + remainingMs);
  node.style.setProperty("--drain-ms", `${Math.max(700, remainingMs)}ms`);
  node.innerHTML = `
    <span class="notice-frame" aria-hidden="true"></span>
    <span class="notice-scan" aria-hidden="true"></span>
    <span class="notice-badge" aria-hidden="true">${noticeKindGlyph(notice.kind)}</span>
    <div class="notice-copy">
      <span class="notice-kicker">SISTEMA · ${escapeHtml(noticeKindLabel(notice.kind))}</span>
      <strong class="notice-title">${escapeHtml(notice.title)}</strong>
      <p class="notice-message">${escapeHtml(notice.message)}</p>
    </div>
    <span class="notice-drain" aria-hidden="true"><i></i></span>`;
  return node;
}

function removeNotice(noticeId: string, immediate = false): void {
  const node = activeNotices.get(noticeId);
  activeNotices.delete(noticeId);
  if (!node) return;
  if (immediate) {
    node.remove();
    return;
  }
  node.classList.add("leaving");
  window.setTimeout(() => node.remove(), 340);
}

function showNotice(notice: SystemNotice): void {
  if (!notice || typeof notice.id !== "string") return;
  if (typeof notice.title !== "string" || typeof notice.message !== "string") return;
  // Evita repetir a mesma notificação (broadcast + fila persistida + reload).
  if (seenNotices.has(notice.id) || activeNotices.has(notice.id)) return;
  if (!noticeIsVisibleTo(notice, playerId)) return;

  const remaining = noticeExpiresAt(notice) - Date.now();
  if (remaining <= 0) {
    markNoticeSeen(notice.id); // já venceu: não reaparece depois de uma reconexão
    return;
  }

  // No máximo 4 pop-ups simultâneos: o mais antigo sai para abrir espaço.
  if (activeNotices.size >= 4) {
    const oldest = activeNotices.keys().next();
    if (!oldest.done) removeNotice(oldest.value, true);
  }

  markNoticeSeen(notice.id);
  const node = createNoticeNode(notice, remaining);
  noticeStack.append(node);
  activeNotices.set(notice.id, node);
  window.setTimeout(() => removeNotice(notice.id), remaining);
}

/** Remove pop-ups vencidos (temporizadores ficam lentos em abas em segundo plano). */
function sweepNotices(): void {
  const now = Date.now();
  for (const [noticeId, node] of [...activeNotices]) {
    if (!node.isConnected) {
      activeNotices.delete(noticeId);
      continue;
    }
    const expiresAt = Number(node.dataset.expiresAt);
    if (Number.isFinite(expiresAt) && now >= expiresAt) removeNotice(noticeId);
  }
}

/* ------------------------------------------------------------------ */
/* Janelas holográficas                                                */
/* ------------------------------------------------------------------ */

function cardHtml(item: SystemWindow): string {
  const colorOk = /^#[0-9a-fA-F]{6}$/.test(item.customColor || "");
  const style = colorOk
    ? `--glow:${item.customColor};--panel-a:color-mix(in srgb, ${item.customColor} 82%, #071426);--panel-b:color-mix(in srgb, ${item.customColor} 58%, #020914);--shine:color-mix(in srgb, ${item.customColor} 24%, transparent);`
    : "";
  const meta = (item.difficulty || item.deadline)
    ? `<div class="window-meta">${item.difficulty ? `<span>DIFICULDADE: ${escapeHtml(item.difficulty)}</span>` : ""}${item.deadline ? `<span>PRAZO: ${escapeHtml(item.deadline)}</span>` : ""}</div>`
    : "";
  return `
    <article class="system-window theme-${escapeHtml(item.theme)} ${item.pinned ? "is-pinned" : ""} ${isPersistent(item) ? "is-persistent" : ""}" data-window="${escapeHtml(item.id)}" style="${style}">
      <div class="window-frame">
        <div class="window-topline"></div>
        <header class="window-header">
          <span class="window-kicker">◈ SYSTEM INTERFACE</span>
          ${item.closable ? `<button type="button" class="window-close" data-close-window="${escapeHtml(item.id)}" data-window-created="${Number(item.createdAt || 0)}" aria-label="Fechar janela">×</button>` : ""}
        </header>
        <div class="window-content">
          <div class="window-category">${escapeHtml(item.category)}</div>
          <h2>${escapeHtml(item.title)}</h2>
          <div class="window-body">${escapeHtml(item.body)}</div>
          ${meta}
        </div>
        <div class="window-bottomline"></div>
      </div>
    </article>`;
}

function renderWindows(state: RoomState): void {
  const now = Date.now();
  const visible = state.windows.filter(visibleToPlayer);

  for (const item of visible) {
    if (isPersistent(item) || isSuppressed(item)) continue;
    if (Number(item.createdAt) + windowDurationMs(item) <= now) {
      // Venceu enquanto a aba estava dormindo: fecha sem tocar no que é novo.
      suppress(item);
      continue;
    }
    if (windowTimers.has(item.id)) continue;
    const remaining = Number(item.createdAt) + windowDurationMs(item) - now;
    const timer = window.setTimeout(() => closeWindow(item.id, Number(item.createdAt)), remaining);
    windowTimers.set(item.id, timer);
  }

  const activeIds = new Set(visible.map((item) => item.id));
  for (const itemId of [...windowTimers.keys()]) {
    if (!activeIds.has(itemId)) clearTimer(itemId);
  }

  const shown = visible.filter((item) => !isSuppressed(item) && (isPersistent(item) || Number(item.createdAt) + windowDurationMs(item) > now));
  const transient = shown.filter((item) => !isPersistent(item)).map(cardHtml).join("");
  const persistent = shown.filter(isPersistent).map(cardHtml).join("");

  // Só reescreve o DOM quando o conteúdo mudou (evita reiniciar as animações).
  if (transient !== windowSignature) {
    windowSignature = transient;
    windowStack.innerHTML = transient;
  }
  if (persistent !== statusSignature) {
    statusSignature = persistent;
    statusStack.innerHTML = persistent;
  }
}

function render(state: RoomState): void {
  latestState = state;
  renderWindows(state);
  for (const notice of state.notices ?? []) showNotice(notice);
}

/* ------------------------------------------------------------------ */
/* Eventos                                                            */
/* ------------------------------------------------------------------ */

// Delegação no elemento raiz: continua funcionando após cada atualização.
root.addEventListener(
  "click",
  (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>("[data-close-window]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const windowId = button.dataset.closeWindow;
    if (!windowId) return;
    closeWindow(windowId, Number(button.dataset.windowCreated || 0));
  },
  true,
);

OBR.onReady(() => {
  void (async () => {
    playerId = await OBR.player.getId();
    loadClosedWindows();
    loadSeenNotices();
    latestState = await readRoomState();
    render(latestState);

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      sweepNotices();
      render(latestState);
    });

    // Batimento: o processo de fundo reabre a HUD se ela parar de responder.
    const ping = () => {
      try {
        void OBR.broadcast
          .sendMessage(HUD_ALIVE_CHANNEL, { playerId, at: Date.now() }, { destination: "ALL" })
          .catch(() => undefined);
      } catch {
        // Sem canal de broadcast: o visual continua funcionando normalmente.
      }
    };
    ping();
    window.setInterval(ping, 4000);

    OBR.room.onMetadataChange((metadata: Record<string, unknown>) => {
      const next = metadata[ROOM_KEY] as RoomState | undefined;
      if (!next || !Array.isArray(next.windows)) return;
      render({
        ...latestState,
        ...next,
        notices: Array.isArray(next.notices) ? next.notices : latestState.notices,
      });
    });

    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event: { data: unknown }) => {
      const message = event.data as SystemBroadcast | SystemNotice | undefined;
      if (!message || typeof message !== "object") return;

      if ("type" in message) {
        const broadcast = message as SystemBroadcast;
        if (broadcast.type === "NOTICE") {
          showNotice(broadcast.notice);
          return;
        }
        if (broadcast.type === "WINDOW_UPSERT") {
          const item = broadcast.window;
          if (!item || typeof item.id !== "string" || typeof item.title !== "string") return;
          const exists = latestState.windows.some((window) => window.id === item.id);
          // Publicação nova do mesmo ID (ficha atualizada) limpa o bloqueio antigo.
          const closedAt = closedWindows.get(item.id);
          if (closedAt !== undefined && closedAt < Number(item.createdAt || 0)) {
            closedWindows.delete(item.id);
            saveClosedWindows();
          }
          latestState = {
            ...latestState,
            windows: exists
              ? latestState.windows.map((window) => (window.id === item.id ? item : window))
              : [item, ...latestState.windows],
          };
          render(latestState);
          return;
        }
        if (broadcast.type === "WINDOW_DELETE") {
          clearTimer(broadcast.windowId);
          latestState = { ...latestState, windows: latestState.windows.filter((window) => window.id !== broadcast.windowId) };
          render(latestState);
          return;
        }
        return;
      }

      // Compatibilidade: versões antigas enviavam a notificação "crua" no canal.
      showNotice(message as SystemNotice);
    });
  })().catch((error) => console.error("Sistema HUD:", error));
});

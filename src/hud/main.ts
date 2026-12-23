import OBR from "@owlbear-rodeo/sdk";
import { readRoomState } from "../shared/room";
import { ABILITY_KEYS, ABILITY_LABELS, abilityValue, escapeHtml, occupationsOf, percentOf } from "../shared/format";
import { categoryGlyph, noticeExpiresAt, noticeIsVisibleTo, noticeKindGlyph, noticeKindLabel } from "../shared/notices";
import {
  BROADCAST_CHANNEL,
  EMPTY_STATE,
  HUD_ALIVE_CHANNEL,
  ROOM_KEY,
  type CharacterSheet,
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

/** Glifo do losango por categoria de janela (mesmo idioma visual dos avisos). */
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
/* Card único: avisos e janelas compartilham o mesmo visual            */
/* ------------------------------------------------------------------ */

interface CardParts {
  variant: string;
  dataAttributes?: string;
  style?: string;
  badge: string;
  kicker: string;
  title: string;
  bodyHtml: string;
  metaHtml?: string;
  /** Só nas notificações: barra que esvazia mostrando o tempo restante. */
  drainMs?: number;
  closable?: { windowId: string; createdAt: number } | undefined;
}

function card(parts: CardParts): string {
  const style = [parts.style, parts.drainMs ? `--drain-ms:${Math.max(700, Math.round(parts.drainMs))}ms` : ""]
    .filter(Boolean)
    .join(";");
  return `
    <article class="sys-card ${parts.variant}" ${parts.dataAttributes ?? ""} ${style ? `style="${style}"` : ""}>
      <span class="sys-frame" aria-hidden="true"></span>
      <span class="sys-scan" aria-hidden="true"></span>
      <span class="sys-badge" aria-hidden="true">${parts.badge}</span>
      <div class="sys-copy">
        <span class="sys-kicker">${parts.kicker}</span>
        <strong class="sys-title">${parts.title}</strong>
        <div class="sys-body">${parts.bodyHtml}</div>
        ${parts.metaHtml ?? ""}
      </div>
      ${parts.closable
        ? `<button type="button" class="sys-close" data-close-window="${escapeHtml(parts.closable.windowId)}" data-window-created="${Number(parts.closable.createdAt) || 0}" aria-label="Fechar janela">×</button>`
        : ""}
      ${parts.drainMs ? `<span class="sys-drain" aria-hidden="true"><i></i></span>` : ""}
    </article>`;
}

/* ------------------------------------------------------------------ */
/* Pop-ups do Sistema (manhwa / Solo Leveling)                         */
/* ------------------------------------------------------------------ */

function createNoticeNode(notice: SystemNotice, remainingMs: number): HTMLElement {
  const kind = String(notice.kind ?? "INFO").toLowerCase();
  const holder = document.createElement("div");
  holder.innerHTML = card({
    variant: `system-notice notice-${kind}`,
    dataAttributes: `data-notice="${escapeHtml(notice.id)}" data-expires-at="${Date.now() + remainingMs}"`,
    badge: noticeKindGlyph(notice.kind),
    kicker: `SISTEMA · ${escapeHtml(noticeKindLabel(notice.kind))}`,
    title: escapeHtml(notice.title),
    bodyHtml: `<p class="sys-message">${escapeHtml(notice.message)}</p>`,
    drainMs: remainingMs,
  });
  return holder.firstElementChild as HTMLElement;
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
/* Janelas holográficas (mesmo card dos avisos)                        */
/* ------------------------------------------------------------------ */

/** A janela da ficha (`sheet-<playerId>` com título "FICHA …") vira um card de atributos. */
function sheetFor(item: SystemWindow): CharacterSheet | undefined {
  if (!item.id.startsWith("sheet-") || !item.title.startsWith("FICHA")) return undefined;
  const owner = item.id.slice("sheet-".length);
  return latestState.characterSheets.find((sheet) => sheet.playerId === owner);
}

function sheetCardBody(sheet: CharacterSheet): string {
  const resources: Array<[string, number, number, string]> = [
    ["PV", sheet.hp, sheet.hpMax, "hp"],
    ["PE", sheet.pe, sheet.peMax, "pe"],
    ["MANA", sheet.mana, sheet.manaMax, "mana"],
  ];
  const attributes = ABILITY_KEYS
    .map((key) => `<span><i>${ABILITY_LABELS[key]}</i>${abilityValue(sheet, key)}</span>`)
    .join("");
  const occupations = occupationsOf(sheet);
  return `
    <div class="sys-res">${resources.map(([label, value, max, tone]) => `<div class="sys-res-line"><span>${label}</span><div class="sys-mini-bar tone-${tone}"><i style="width:${percentOf(value, max)}%"></i></div><b>${Number(value) || 0}<em>/${Number(max) || 0}</em></b></div>`).join("")}</div>
    <div class="sys-attrs">${attributes}</div>
    <p class="sys-line">NÍVEL ${Number(sheet.level) || 1} · ${escapeHtml(sheet.className || "SEM CLASSE")}${occupations.length ? ` · ${occupations.map(escapeHtml).join(" · ")}` : ""}</p>`;
}

function windowCard(item: SystemWindow): string {
  const sheet = sheetFor(item);
  const colorOk = /^#[0-9a-fA-F]{6}$/.test(item.customColor || "");
  const style = colorOk
    ? `--accent:${item.customColor};--accent-soft:color-mix(in srgb, ${item.customColor} 26%, transparent);--panel-top:color-mix(in srgb, ${item.customColor} 30%, #04101f);--panel-bottom:#04101ff7`
    : "";
  const meta: string[] = [];
  if (item.difficulty) meta.push(`<span>${escapeHtml(item.difficulty)}</span>`);
  if (item.deadline) meta.push(`<span>PRAZO ${escapeHtml(item.deadline)}</span>`);
  if (isPersistent(item)) meta.push('<span class="sys-chip">FIXA</span>');
  return card({
    variant: `system-window theme-${escapeHtml(item.theme)} ${item.pinned ? "is-pinned" : ""} ${isPersistent(item) ? "is-persistent" : "is-timed"}`,
    dataAttributes: `data-window="${escapeHtml(item.id)}"`,
    style,
    badge: categoryGlyph(item.category),
    kicker: `SISTEMA · ${escapeHtml(item.category)}`,
    title: escapeHtml(sheet ? sheet.characterName : item.title),
    bodyHtml: sheet ? sheetCardBody(sheet) : `<p class="sys-message">${escapeHtml(item.body)}</p>`,
    metaHtml: meta.length ? `<div class="sys-meta">${meta.join("")}</div>` : "",
    closable: item.closable ? { windowId: item.id, createdAt: Number(item.createdAt || 0) } : undefined,
  });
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
  const transient = shown.filter((item) => !isPersistent(item)).map(windowCard).join("");
  const persistent = shown.filter(isPersistent).map(windowCard).join("");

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
        if (broadcast.type === "HUD_DISMISS") {
          // A HUD é click-through: o × do card nunca recebe clique. Quem fecha
          // uma janela é a central do jogador, que avisa por aqui.
          if (broadcast.playerId && broadcast.playerId !== playerId) return;
          closeWindow(broadcast.windowId, Number(broadcast.createdAt) || 0);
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

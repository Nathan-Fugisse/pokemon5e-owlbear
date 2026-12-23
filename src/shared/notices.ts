import { DEFAULT_NOTICE_MS, MAX_NOTICE_MS, MIN_NOTICE_MS, type NoticeKind, type SystemNotice } from "./types";

const KIND_LABEL: Record<NoticeKind, string> = {
  MISSION: "NOVA MISSÃO",
  WARNING: "ALERTA",
  REWARD: "RECOMPENSA",
  INFO: "SISTEMA",
};

const KIND_GLYPH: Record<NoticeKind, string> = {
  MISSION: "◆",
  WARNING: "!",
  REWARD: "✦",
  INFO: "i",
};

/**
 * Glifo do badge (losango) por categoria de janela. Fica no módulo compartilhado
 * para a HUD e a central do jogador desenharem exatamente o mesmo símbolo.
 */
const CATEGORY_GLYPH: Record<string, string> = {
  "MISSÃO": "◆",
  "INFORMAÇÃO": "i",
  "ALERTA": "!",
  "STATUS": "◈",
  "EVENTO": "✦",
  "CONQUISTA": "★",
  "CONDIÇÃO": "▲",
  "RECOMPENSA": "✦",
};

export function categoryGlyph(category: string): string {
  return CATEGORY_GLYPH[category] ?? "◈";
}

export function noticeKindLabel(kind: NoticeKind): string {
  return KIND_LABEL[kind] ?? KIND_LABEL.INFO;
}

export function noticeKindGlyph(kind: NoticeKind): string {
  return KIND_GLYPH[kind] ?? KIND_GLYPH.INFO;
}

/** Duração normalizada (2s a 30s). Protege contra valores inválidos vindos da sala. */
export function noticeDuration(notice: SystemNotice): number {
  const raw = Number(notice?.duration);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_NOTICE_MS;
  return Math.max(MIN_NOTICE_MS, Math.min(raw, MAX_NOTICE_MS));
}

/** Prazo absoluto calculado a partir do instante original de envio. */
export function noticeExpiresAt(notice: SystemNotice): number {
  const createdAt = Number(notice?.createdAt);
  const base = Number.isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now();
  return base + noticeDuration(notice);
}

export function noticeIsVisibleTo(notice: SystemNotice, playerId: string): boolean {
  const ids = notice?.recipientIds;
  if (!Array.isArray(ids) || ids.length === 0) return true;
  return ids.includes(playerId);
}

/** Mantém apenas notificações ainda válidas, das mais novas para as mais antigas. */
export function pruneNotices(notices: SystemNotice[] | undefined, limit = 6, now = Date.now()): SystemNotice[] {
  if (!Array.isArray(notices)) return [];
  const valid = notices
    .filter((notice) => notice && typeof notice.id === "string" && typeof notice.title === "string")
    .filter((notice) => noticeExpiresAt(notice) > now)
    .slice(-limit);
  return valid.map((notice) => ({ ...notice, message: String(notice.message ?? "").slice(0, 400) }));
}

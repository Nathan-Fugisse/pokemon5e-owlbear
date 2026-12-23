import type { AbilityKey, CharacterSheet, RoomState, SystemWindow } from "./types";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapa qualquer valor (inclusive `undefined`) antes de entrar em um template HTML. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

export const ABILITY_KEYS: AbilityKey[] = ["for", "des", "con", "int", "sab", "car"];

export const ABILITY_LABELS: Record<AbilityKey, string> = {
  for: "FOR",
  des: "DES",
  con: "CON",
  int: "INT",
  sab: "SAB",
  car: "CAR",
};

export function abilityValue(sheet: CharacterSheet | undefined, key: AbilityKey): number {
  const value = Number(sheet?.attributes?.[key]);
  return Number.isFinite(value) ? Math.trunc(value) : 0;
}

export function percentOf(value: number, max: number): number {
  const safeMax = Number(max);
  const safeValue = Number(value);
  if (!Number.isFinite(safeMax) || safeMax <= 0) return 0;
  const ratio = (Number.isFinite(safeValue) ? safeValue : 0) / safeMax;
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

export function occupationsOf(sheet: CharacterSheet | undefined): string[] {
  if (!sheet) return [];
  return [sheet.occupation1, sheet.occupation2, sheet.occupation3]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
}

/** Compara nomes ignorando caixa, acentos e espaços extras. */
export function normalizeName(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * Ficha do jogador: primeiro pelo id (caminho normal) e, se não houver,
 * pelo nome do participante gravado na ficha.
 *
 * Por que o segundo critério existe: o id do participante é do Owlbear e pode
 * mudar quando ele sai e volta para a sala, quando entra por outro navegador
 * ou quando o mestre recarrega o convite. Antes, qualquer mudança de id deixava
 * a ficha "invisível" — salva na sala, mas sem dono reconhecido.
 */
export function findSheet(
  state: RoomState | undefined,
  playerId: string,
  playerName?: string,
): CharacterSheet | undefined {
  const sheets = state?.characterSheets ?? [];
  if (playerId) {
    const byId = sheets.find((sheet) => sheet?.playerId === playerId);
    if (byId) return byId;
  }
  const wanted = normalizeName(playerName);
  if (!wanted) return undefined;
  return sheets.find((sheet) => normalizeName(sheet?.playerName) === wanted);
}

/** Texto completo da ficha, usado no corpo da janela holográfica. */
export function sheetWindowBody(sheet: CharacterSheet): string {
  const occupations = occupationsOf(sheet).join(" / ") || "Não definidas";
  return [
    `PERSONAGEM: ${sheet.characterName}`,
    `NÍVEL: ${sheet.level} · EXP: ${sheet.experience ?? 0} · PONTOS DE ATRIBUTO: ${sheet.attributePoints ?? 0}`,
    `CLASSE: ${sheet.className || "Não definida"}`,
    `OCUPAÇÕES: ${occupations}`,
    "",
    "ATRIBUTOS",
    `${ABILITY_LABELS.for} ${abilityValue(sheet, "for")} · ${ABILITY_LABELS.des} ${abilityValue(sheet, "des")} · ${ABILITY_LABELS.con} ${abilityValue(sheet, "con")}`,
    `${ABILITY_LABELS.int} ${abilityValue(sheet, "int")} · ${ABILITY_LABELS.sab} ${abilityValue(sheet, "sab")} · ${ABILITY_LABELS.car} ${abilityValue(sheet, "car")}`,
    "",
    "RECURSOS",
    `PV ${sheet.hp}/${sheet.hpMax} · PE ${sheet.pe}/${sheet.peMax} · MANA ${sheet.mana}/${sheet.manaMax}`,
    `ESQUIVA PASSIVA ${sheet.passiveDodge} · REDUÇÃO DE DANO ${sheet.damageReduction}`,
  ].join("\n");
}

/**
 * Janela permanente de ficha/status.
 * O ID é estável por jogador (`sheet-<playerId>`), mas cada publicação carrega
 * um `createdAt` novo — é assim que a HUD percebe que precisa exibir de novo
 * mesmo depois de o jogador ter fechado a versão anterior.
 */
export function sheetWindow(sheet: CharacterSheet, createdAt = Date.now()): SystemWindow {
  return {
    id: `sheet-${sheet.playerId}`,
    title: `FICHA — ${sheet.characterName}`,
    category: "STATUS",
    body: sheetWindowBody(sheet),
    theme: "blue",
    difficulty: `Nível ${sheet.level}`,
    deadline: "",
    recipients: "selected",
    recipientIds: [sheet.playerId],
    createdAt,
    durationSeconds: 0,
    persistent: true,
    closable: true,
    minimizedByDefault: false,
    pinned: true,
  };
}

/** Recalcula a janela de ficha a partir do estado da sala (usado para reenviar). */
export function sheetWindowFor(state: RoomState, playerId: string): SystemWindow | undefined {
  const sheet = findSheet(state, playerId);
  if (!sheet) return undefined;
  return sheetWindow(sheet);
}

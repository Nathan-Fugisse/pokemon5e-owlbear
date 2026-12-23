export const EXTENSION_ID = "com.projetosistema.owlbear";
export const ROOM_KEY = `${EXTENSION_ID}/room-state`;
export const BROADCAST_CHANNEL = `${EXTENSION_ID}/notifications`;
export const HUD_ALIVE_CHANNEL = `${EXTENSION_ID}/hud-alive`;
export const STATUS_ALIVE_CHANNEL = `${EXTENSION_ID}/status-alive`;
export const PLAYER_NAME_KEY = `${EXTENSION_ID}/player-name`;

/** Camada holográfica (click-through) desenhada sobre o tabuleiro. */
export const HUD_MODAL_ID = `${EXTENSION_ID}/hud-overlay`;
/** Janela interativa da ficha do jogador (botão STATUS). */
export const STATUS_MODAL_ID = `${EXTENSION_ID}/status-sheet`;
/** Botão STATUS permanente na barra de ferramentas do Owlbear. */
export const STATUS_ACTION_ID = `${EXTENSION_ID}/status-action`;

export const MIN_NOTICE_MS = 2000;
export const MAX_NOTICE_MS = 30000;
export const DEFAULT_NOTICE_MS = 7000;

export type WindowCategory = "MISSÃO" | "INFORMAÇÃO" | "ALERTA" | "STATUS" | "EVENTO" | "CONQUISTA" | "CONDIÇÃO" | "RECOMPENSA";
export type WindowTheme = "blue" | "red" | "green" | "purple" | "gold";
export type RecipientMode = "all" | "selected";
export type AbilityKey = "for" | "des" | "con" | "int" | "sab" | "car";
export type NoticeKind = "MISSION" | "WARNING" | "REWARD" | "INFO";

export interface SystemWindow {
  id: string;
  title: string;
  category: WindowCategory;
  body: string;
  theme: WindowTheme;
  customColor?: string;
  difficulty: string;
  deadline: string;
  recipients: RecipientMode;
  recipientIds: string[];
  createdAt: number;
  durationSeconds?: number;
  /**
   * Janela permanente: não expira por tempo, só desaparece quando o jogador
   * fecha ou quando o mestre publica uma nova versão. Usada pelas fichas.
   */
  persistent?: boolean;
  closable: boolean;
  minimizedByDefault: boolean;
  pinned: boolean;
}

export interface CharacterSheet {
  playerId: string;
  /**
   * Nome do participante no momento em que o mestre salvou a ficha.
   * Serve de segunda via para achar a ficha: se o Owlbear trocar o id do
   * jogador (reconexão, reentrada na sala), o vínculo por nome continua valendo.
   */
  playerName?: string;
  characterName: string;
  level: number;
  experience?: number;
  experienceToNext?: number;
  attributePoints?: number;
  className?: string;
  titles?: string[];
  occupation1: string;
  occupation2: string;
  occupation3: string;
  attributes: Record<AbilityKey, number>;
  hp: number;
  hpMax: number;
  pe: number;
  peMax: number;
  mana: number;
  manaMax: number;
  passiveDodge: number;
  damageReduction: number;
  updatedAt: number;
}

export interface SystemMission {
  id: string;
  title: string;
  description: string;
  difficulty: string;
  deadline: string;
  objectives: string[];
  rewards: string;
  status: "DISPONÍVEL" | "EM ANDAMENTO" | "CONCLUÍDA" | "FALHOU";
  recipients: RecipientMode;
  recipientIds: string[];
  createdAt: number;
}

export interface SystemAchievement { id: string; title: string; description: string; reward: string; recipientIds: string[]; createdAt: number; }
export interface SystemCondition { id: string; name: string; description: string; duration: string; recipientIds: string[]; createdAt: number; }
export interface SystemHistoryItem { id: string; kind: string; title: string; message: string; createdAt: number; }
export interface InventoryItem { id: string; playerId: string; name: string; quantity: number; description: string; createdAt: number; }

/**
 * Pop-up de notificação do "Sistema" (estilo manhwa / Solo Leveling).
 * `recipientIds` ausente significa "todos os participantes".
 */
export interface SystemNotice {
  id: string;
  title: string;
  message: string;
  kind: NoticeKind;
  /** Duração total em milissegundos. */
  duration: number;
  /** Instante original de envio (o prazo é calculado a partir daqui). */
  createdAt: number;
  recipientIds?: string[];
}

export interface RoomState {
  schemaVersion: 2;
  windows: SystemWindow[];
  characterSheets: CharacterSheet[];
  missions: SystemMission[];
  achievements: SystemAchievement[];
  conditions: SystemCondition[];
  inventory: InventoryItem[];
  history: SystemHistoryItem[];
  /** Fila curta de notificações recentes, para HUDs que abrem/recarregam depois. */
  notices: SystemNotice[];
  updatedAt: number;
}

export type SystemBroadcast =
  | { type: "WINDOW_UPSERT"; window: SystemWindow }
  | { type: "WINDOW_DELETE"; windowId: string }
  | { type: "NOTICE"; notice: SystemNotice }
  | { type: "STATUS_OPEN"; requestedBy?: string }
  /** Pedido da própria janela de ficha para o processo de fundo fechá-la. */
  | { type: "CLOSE_STATUS"; playerId: string }
  /** Pedido para a HUD esconder uma janela (o jogador fecha pela central). */
  | { type: "HUD_DISMISS"; windowId: string; createdAt?: number; playerId?: string };

export const EMPTY_STATE: RoomState = {
  schemaVersion: 2,
  windows: [],
  characterSheets: [],
  missions: [],
  achievements: [],
  conditions: [],
  inventory: [],
  history: [],
  notices: [],
  updatedAt: Date.now(),
};

export function proficiencyForLevel(level: number): number {
  if (level <= 10) return 2;
  if (level <= 20) return 3;
  if (level <= 30) return 4;
  return 5;
}

export const EXTENSION_ID = "com.projetosistema.owlbear";
export const ROOM_KEY = `${EXTENSION_ID}/room-state`;
export const BROADCAST_CHANNEL = `${EXTENSION_ID}/notifications`;
export const PLAYER_NAME_KEY = `${EXTENSION_ID}/player-name`;

export type WindowCategory = "MISSÃO" | "INFORMAÇÃO" | "ALERTA" | "STATUS" | "EVENTO" | "CONQUISTA" | "CONDIÇÃO" | "RECOMPENSA";
export type WindowTheme = "blue" | "red" | "green" | "purple" | "gold";
export type RecipientMode = "all" | "selected";
export type AbilityKey = "for" | "des" | "con" | "int" | "sab" | "car";
export type SkillName = "Acrobacia" | "Adestrar Animais" | "Arcanismo" | "Atletismo" | "Atuação" | "Enganação" | "Furtividade" | "História" | "Intimidação" | "Intuição" | "Investigação" | "Medicina" | "Natureza" | "Percepção" | "Persuasão" | "Prestidigitação" | "Religião" | "Sobrevivência";

export interface SystemWindow {
  id: string; title: string; category: WindowCategory; body: string; theme: WindowTheme;
  difficulty: string; deadline: string; recipients: RecipientMode; recipientIds: string[];
  createdAt: number; closable: boolean; minimizedByDefault: boolean; pinned: boolean;
}
export interface CharacterSheet {
  playerId: string; characterName: string; level: number; experience?: number; experienceToNext?: number; attributePoints?: number; className?: string; titles?: string[]; occupation1: string; occupation2: string; occupation3: string;
  attributes: Record<AbilityKey, number>;
  hp: number; hpMax: number; pe: number; peMax: number; mana: number; manaMax: number;
  passiveDodge: number; damageReduction: number; skills: Partial<Record<SkillName, number>>;
  updatedAt: number;
}
export interface SystemMission {
  id: string; title: string; description: string; difficulty: string; deadline: string;
  objectives: string[]; rewards: string; status: "DISPONÍVEL" | "EM ANDAMENTO" | "CONCLUÍDA" | "FALHOU";
  recipients: RecipientMode; recipientIds: string[]; createdAt: number;
}
export interface SystemAchievement { id: string; title: string; description: string; reward: string; recipientIds: string[]; createdAt: number; }
export interface SystemCondition { id: string; name: string; description: string; duration: string; recipientIds: string[]; createdAt: number; }
export interface SystemHistoryItem { id: string; kind: string; title: string; message: string; createdAt: number; }
export interface InventoryItem { id: string; playerId: string; name: string; quantity: number; description: string; createdAt: number; }
export interface RoomState {
  schemaVersion: 2; windows: SystemWindow[]; characterSheets: CharacterSheet[];
  missions: SystemMission[]; achievements: SystemAchievement[]; conditions: SystemCondition[]; inventory: InventoryItem[];
  history: SystemHistoryItem[]; updatedAt: number;
}
export interface SystemNotice { id: string; title: string; message: string; kind: "MISSION" | "WARNING" | "REWARD" | "INFO"; duration: number; createdAt: number; }
export type SystemBroadcast = { type: "WINDOW_UPSERT"; window: SystemWindow } | { type: "WINDOW_DELETE"; windowId: string } | { type: "NOTICE"; notice: SystemNotice };
export const EMPTY_STATE: RoomState = { schemaVersion: 2, windows: [], characterSheets: [], missions: [], achievements: [], conditions: [], inventory: [], history: [], updatedAt: Date.now() };
export const SKILL_ABILITIES: Record<SkillName, AbilityKey> = {
  "Atletismo":"for", "Acrobacia":"des", "Furtividade":"des", "Prestidigitação":"des",
  "Arcanismo":"int", "História":"int", "Investigação":"int", "Natureza":"int", "Religião":"int",
  "Adestrar Animais":"sab", "Intuição":"sab", "Medicina":"sab", "Percepção":"sab", "Sobrevivência":"sab",
  "Atuação":"car", "Enganação":"car", "Intimidação":"car", "Persuasão":"car"
};
export function proficiencyForLevel(level: number): number {
  if (level <= 10) return 2; if (level <= 20) return 3; if (level <= 30) return 4; return 5;
}

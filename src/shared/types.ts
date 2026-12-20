export const EXTENSION_ID = "com.projetosistema.owlbear";
export const ROOM_KEY = `${EXTENSION_ID}/room-state`;
export const BROADCAST_CHANNEL = `${EXTENSION_ID}/notifications`;
export const PLAYER_NAME_KEY = `${EXTENSION_ID}/player-name`;

export type WindowCategory = "MISSÃO" | "INFORMAÇÃO" | "ALERTA" | "STATUS" | "EVENTO";
export type WindowTheme = "blue" | "red" | "green" | "purple" | "gold";
export type RecipientMode = "all" | "selected";

export interface SystemWindow {
  id: string;
  title: string;
  category: WindowCategory;
  body: string;
  theme: WindowTheme;
  difficulty: string;
  deadline: string;
  recipients: RecipientMode;
  recipientIds: string[];
  createdAt: number;
  closable: boolean;
  minimizedByDefault: boolean;
  pinned: boolean;
}

export interface RoomState {
  schemaVersion: 1;
  windows: SystemWindow[];
  updatedAt: number;
}

export interface SystemNotice {
  id: string;
  title: string;
  message: string;
  kind: "MISSION" | "WARNING" | "REWARD" | "INFO";
  duration: number;
  createdAt: number;
}

export const EMPTY_STATE: RoomState = {
  schemaVersion: 1,
  windows: [],
  updatedAt: Date.now(),
};

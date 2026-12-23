import OBR from "@owlbear-rodeo/sdk";
import { EMPTY_STATE, ROOM_KEY, type RoomState } from "./types";
import { pruneNotices } from "./notices";

/** Lê o estado compartilhado da sala, migrando dados antigos sem perder informação. */
export async function readRoomState(): Promise<RoomState> {
  const metadata = await OBR.room.getMetadata();
  const value = metadata[ROOM_KEY] as Partial<RoomState> | undefined;
  if (!value || !Array.isArray(value.windows)) return { ...EMPTY_STATE, notices: [] };
  const arrayOf = <T,>(input: unknown): T[] => (Array.isArray(input) ? (input as T[]) : []);
  return {
    ...EMPTY_STATE,
    ...value,
    schemaVersion: 2,
    windows: arrayOf(value.windows),
    characterSheets: arrayOf(value.characterSheets),
    missions: arrayOf(value.missions),
    achievements: arrayOf(value.achievements),
    conditions: arrayOf(value.conditions),
    inventory: arrayOf(value.inventory),
    history: arrayOf(value.history),
    notices: pruneNotices(arrayOf(value.notices)),
  } as RoomState;
}

/** Grava o estado compartilhado. Somente o mestre da sala pode escrever. */
export async function writeRoomState(state: RoomState): Promise<void> {
  if ((await OBR.player.getRole()) !== "GM") throw new Error("Somente o mestre pode modificar o Sistema.");
  const safeState: RoomState = {
    ...state,
    schemaVersion: 2,
    updatedAt: Date.now(),
    windows: state.windows.slice(0, 30),
    missions: state.missions.slice(0, 40),
    achievements: state.achievements.slice(0, 60),
    conditions: state.conditions.slice(0, 40),
    inventory: state.inventory.slice(0, 200),
    history: state.history.slice(-80),
    characterSheets: state.characterSheets.slice(0, 30),
    // Fila curta: as notificações já foram entregues por broadcast; aqui ficam
    // apenas para HUDs que abrem/recarregam poucos segundos depois.
    notices: pruneNotices(state.notices, 6),
  };
  const serialized = JSON.stringify(safeState);
  if (new TextEncoder().encode(serialized).length > 24000) {
    throw new Error("Os dados do Sistema ultrapassaram o limite seguro de 24 KB dos metadados. Reduza textos ou registros antigos.");
  }
  await OBR.room.setMetadata({ [ROOM_KEY]: safeState });
  // Mantém o objeto em memória alinhado com o que foi realmente gravado.
  state.notices = safeState.notices;
  state.updatedAt = safeState.updatedAt;
}

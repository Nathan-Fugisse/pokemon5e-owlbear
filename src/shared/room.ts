import OBR from "@owlbear-rodeo/sdk";
import { EMPTY_STATE, ROOM_KEY, type RoomState } from "./types";

export async function readRoomState(): Promise<RoomState> {
  const metadata = await OBR.room.getMetadata();
  const value = metadata[ROOM_KEY] as Partial<RoomState> | undefined;
  if (!value || !Array.isArray(value.windows)) return EMPTY_STATE;
  // Migração transparente dos dados salvos nas versões 2.0.x.
  return {
    ...EMPTY_STATE, ...value, schemaVersion: 2,
    characterSheets: Array.isArray(value.characterSheets) ? value.characterSheets : [],
    missions: Array.isArray(value.missions) ? value.missions : [],
    achievements: Array.isArray(value.achievements) ? value.achievements : [],
    conditions: Array.isArray(value.conditions) ? value.conditions : [],
    inventory: Array.isArray(value.inventory) ? value.inventory : [],
    history: Array.isArray(value.history) ? value.history : [],
  } as RoomState;
}

export async function writeRoomState(state: RoomState): Promise<void> {
  if ((await OBR.player.getRole()) !== "GM") throw new Error("Somente o mestre pode modificar o Sistema.");
  const safeState: RoomState = {
    ...state, schemaVersion: 2, updatedAt: Date.now(),
    windows: state.windows.slice(0, 30), missions: state.missions.slice(0, 40),
    achievements: state.achievements.slice(0, 60), conditions: state.conditions.slice(0, 40), inventory: state.inventory.slice(0, 200),
    history: state.history.slice(-80), characterSheets: state.characterSheets.slice(0, 30),
  };
  const serialized = JSON.stringify(safeState);
  if (new TextEncoder().encode(serialized).length > 24000) {
    throw new Error("Os dados do Sistema ultrapassaram o limite seguro de 24 KB dos metadados. Reduza textos ou registros antigos.");
  }
  await OBR.room.setMetadata({ [ROOM_KEY]: safeState });
}

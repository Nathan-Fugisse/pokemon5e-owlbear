import OBR from "@owlbear-rodeo/sdk";
import { EMPTY_STATE, ROOM_KEY, type RoomState } from "./types";

export async function readRoomState(): Promise<RoomState> {
  const metadata = await OBR.room.getMetadata();
  const value = metadata[ROOM_KEY] as RoomState | undefined;
  if (!value || value.schemaVersion !== 1 || !Array.isArray(value.windows)) return EMPTY_STATE;
  return value;
}

export async function writeRoomState(state: RoomState): Promise<void> {
  if ((await OBR.player.getRole()) !== "GM") throw new Error("Somente o mestre pode modificar o Sistema.");
  const safeState: RoomState = { ...state, updatedAt: Date.now(), windows: state.windows.slice(0, 30) };
  const serialized = JSON.stringify(safeState);
  if (new TextEncoder().encode(serialized).length > 12000) {
    throw new Error("O conteúdo está muito grande para ser salvo nos metadados da sala. Reduza o texto ou a quantidade de janelas.");
  }
  await OBR.room.setMetadata({ [ROOM_KEY]: safeState });
}

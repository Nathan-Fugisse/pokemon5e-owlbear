import OBR from "@owlbear-rodeo/sdk";
import { EMPTY_STATE, ROOM_KEY, type RoomState } from "./types";
import { pruneNotices } from "./notices";

const delay = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/**
 * Metadados chegam de forma assíncrona em um iframe recém-aberto.
 *
 * Sintoma real (janela de Status): o painel abria mostrando "nenhuma ficha
 * salva" mesmo com a ficha na sala, porque `OBR.onReady` dispara antes de a
 * sala ser sincronizada com aquele iframe e `getMetadata()` respondia `{}`.
 * `onMetadataChange` não dispara para essa sincronização inicial, então a tela
 * ficava vazia até alguém apertar ATUALIZAR.
 *
 * Solução: enquanto o objeto vier **completamente vazio**, tentamos de novo por
 * cerca de 1 s. Se houver qualquer chave (a sala está sincronizada) e a nossa
 * não estiver, a extensão realmente nunca gravou nada e o retorno é imediato.
 */
const READ_ATTEMPTS = 6;
const READ_DELAY_MS = 200;

function normalizeState(value: Partial<RoomState>): RoomState {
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

/** Lê o estado compartilhado da sala, migrando dados antigos sem perder informação. */
export async function readRoomState(): Promise<RoomState> {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const metadata = (await OBR.room.getMetadata().catch(() => ({}))) as Record<string, unknown>;
    const value = metadata[ROOM_KEY] as Partial<RoomState> | undefined;
    if (value && Array.isArray(value.windows)) return normalizeState(value);
    // Sala sincronizada e sem estado nosso: não há o que esperar.
    if (Object.keys(metadata).length > 0) return { ...EMPTY_STATE, notices: [] };
    if (attempt < READ_ATTEMPTS - 1) await delay(READ_DELAY_MS);
  }
  return { ...EMPTY_STATE, notices: [] };
}

/**
 * Papel do participante em cache.
 *
 * `OBR.player.getRole()` é uma mensagem para o app hospedeiro e pode demorar
 * mais que os 5 s de timeout do SDK ("OBR_PLAYER_GET_ROLE took longer than
 * 5000ms"). Isso não pode derrubar a central nem bloquear cada gravação:
 * guardamos o último papel conhecido e só perguntamos de novo quando não há
 * nada em memória.
 */
let cachedRole: "GM" | "PLAYER" | "" = "";

export function rememberRole(role: string): "GM" | "PLAYER" {
  cachedRole = role === "GM" ? "GM" : "PLAYER";
  return cachedRole;
}

export async function currentRole(): Promise<"GM" | "PLAYER"> {
  if (cachedRole) return cachedRole;
  try {
    return rememberRole(await OBR.player.getRole());
  } catch (error) {
    // Sem resposta: assume jogador (menos poder) para não expor ferramentas de
    // mestre a quem não confirmou o papel; a próxima chamada tenta de novo.
    console.warn("Sistema: papel do participante não respondeu, assumindo jogador.", error);
    return "PLAYER";
  }
}

/** Grava o estado compartilhado. Somente o mestre da sala pode escrever. */
export async function writeRoomState(state: RoomState): Promise<void> {
  if ((await currentRole()) !== "GM") throw new Error("Somente o mestre pode modificar o Sistema.");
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

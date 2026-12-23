import OBR from "@owlbear-rodeo/sdk";
import { HUD_ALIVE_CHANNEL, STATUS_ALIVE_CHANNEL, type RoomState } from "./types";

/**
 * Diagnóstico do cliente.
 *
 * Serve para responder, em 10 segundos e sem abrir o console: a HUD está
 * respondendo? a janela de ficha está aberta? a sala está perto do limite de
 * 24 KB? qual foi o último erro? — exatamente o que faltava quando a extensão
 * "parou de funcionar" e não havia como saber o motivo.
 */

const STALE_MS = 12000;
const MAX_STATE_BYTES = 24000;

interface LiveStatus {
  /** Já respondeu alguma vez nesta sessão. */
  seen: boolean;
  /** Tempo desde a última resposta, em ms (null quando nunca respondeu). */
  ageMs: number | null;
  /** Respondendo agora (batimento recente). */
  alive: boolean;
}

let hudLastAt = 0;
let statusLastAt = 0;
let lastError = "";
let lastErrorAt = 0;
let listening = false;

function isMine(data: unknown, playerId: string): boolean {
  const payload = data as { playerId?: string } | undefined;
  return !payload?.playerId || payload.playerId === playerId;
}

export function startDiagnostics(playerId: string): void {
  if (listening) return;
  listening = true;

  try {
    OBR.broadcast.onMessage(HUD_ALIVE_CHANNEL, (event) => {
      if (isMine(event.data, playerId)) hudLastAt = Date.now();
    });
    OBR.broadcast.onMessage(STATUS_ALIVE_CHANNEL, (event) => {
      if (isMine(event.data, playerId)) statusLastAt = Date.now();
    });
  } catch (error) {
    recordError(error instanceof Error ? error.message : String(error));
  }

  window.addEventListener("error", (event) => recordError(event.message));
  window.addEventListener("unhandledrejection", (event) => {
    recordError(event.reason instanceof Error ? event.reason.message : String(event.reason));
  });
}

export function recordError(message: string): void {
  lastError = String(message ?? "").slice(0, 240);
  lastErrorAt = Date.now();
}

function live(lastAt: number): LiveStatus {
  if (!lastAt) return { seen: false, ageMs: null, alive: false };
  const ageMs = Date.now() - lastAt;
  return { seen: true, ageMs, alive: ageMs < STALE_MS };
}

export function hudStatus(): LiveStatus {
  return live(hudLastAt);
}

export function statusSheetStatus(): LiveStatus {
  return live(statusLastAt);
}

function label(status: LiveStatus): string {
  if (!status.seen) return "nunca respondeu";
  const seconds = Math.round((status.ageMs ?? 0) / 1000);
  const age = seconds < 60 ? `${seconds}s` : `${Math.round(seconds / 60)}min`;
  return status.alive ? `respondendo (há ${age})` : `sem resposta (último: ${age})`;
}

export interface DiagnosticsInput {
  version: string;
  role: string;
  playerId: string;
  state: RoomState | undefined;
  /** Motivo da última gravação que falhou (vazio quando está tudo gravado). */
  saveError?: string;
}

/** Relatório em texto puro: aparece no painel e pode ser copiado para suporte. */
export function diagnosticsReport(input: DiagnosticsInput): string {
  const state = input.state;
  const bytes = state ? new TextEncoder().encode(JSON.stringify(state)).length : 0;
  const kb = (bytes / 1024).toFixed(1).replace(".", ",");
  const limit = (MAX_STATE_BYTES / 1024).toFixed(0);
  const percent = Math.min(100, Math.round((bytes / MAX_STATE_BYTES) * 100));
  const error = lastError
    ? `${lastError} (${new Date(lastErrorAt).toLocaleTimeString("pt-BR")})`
    : "nenhum erro capturado";

  return [
    `VERSÃO      ${input.version}`,
    `PAPEL       ${input.role === "GM" ? "MESTRE" : "JOGADOR"}`,
    `PARTICIPANTE ${input.playerId || "(desconhecido)"}`,
    `SALA        ${kb} KB / ${limit} KB (${percent}%)`,
    `JANELAS     ${state?.windows?.length ?? 0}`,
    `FICHAS      ${state?.characterSheets?.length ?? 0}${(state?.characterSheets ?? []).length ? ` (${(state?.characterSheets ?? []).map((sheet) => `${sheet.characterName}→${(sheet.playerName || sheet.playerId).slice(0, 8)}`).join(", ")})` : ""}`,
    `AVISOS      ${state?.notices?.length ?? 0}`,
    `HUD         ${label(hudStatus())}`,
    `FICHA       ${label(statusSheetStatus())}`,
    `GRAVAÇÃO    ${input.saveError ? `FALHOU — ${input.saveError}` : "ok (última gravação nos metadados)"}`,
    `ÚLTIMO ERRO ${error}`,
  ].join("\n");
}

export function isStateNearLimit(state: RoomState | undefined): boolean {
  if (!state) return false;
  return new TextEncoder().encode(JSON.stringify(state)).length > MAX_STATE_BYTES * 0.85;
}

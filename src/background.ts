import OBR from "@owlbear-rodeo/sdk";
import { openHud, openStatus } from "./shared/hud";
import {
  BROADCAST_CHANNEL,
  HUD_ALIVE_CHANNEL,
  PLAYER_NAME_KEY,
  STATUS_ACTION_ID,
  STATUS_ALIVE_CHANNEL,
  type SystemBroadcast,
} from "./shared/types";

/** Quanto tempo sem "batimento" da HUD indica que a camada caiu/foi fechada. */
const HUD_STALE_MS = 12000;
/** Evita reabrir a HUD em loop enquanto a janela anterior ainda está carregando. */
const HUD_REOPEN_COOLDOWN_MS = 6000;
/** Depois desse número de tentativas sem sucesso, paramos de insistir sozinhos. */
const HUD_MAX_ATTEMPTS = 6;

let hudOpening = false;
let hudOpenedAt = 0;
let hudAttempts = 0;
let lastHudAlive = 0;
let lastStatusAlive = 0;
let playerId = "";

function statusIcon(): string {
  try {
    return new URL("status-icon.svg", window.location.href).href;
  } catch {
    return "/status-icon.svg";
  }
}

async function syncProfileName(): Promise<void> {
  try {
    const profileName = (await OBR.player.getName()).trim();
    if (!profileName) return;
    const metadata = await OBR.player.getMetadata();
    if (metadata[PLAYER_NAME_KEY] !== profileName) {
      await OBR.player.setMetadata({ [PLAYER_NAME_KEY]: profileName });
    }
  } catch (error) {
    // A sincronização do nome nunca deve impedir a HUD de abrir.
    console.warn("Sistema: não foi possível sincronizar o nome do perfil.", error);
  }
}

/**
 * Garante que a camada holográfica esteja aberta neste cliente.
 * `force` ignora o teste de "batimento" (usado na inicialização e quando uma
 * notificação chega com a HUD fechada — o jogador não pode perder o pop-up).
 */
async function ensureHud(force = false): Promise<void> {
  if (hudOpening) return;
  // A ficha do jogador está aberta: não abrimos a HUD por cima dela.
  if (Date.now() - lastStatusAlive < 8000) return;
  const fresh = lastHudAlive > 0 && Date.now() - lastHudAlive < HUD_STALE_MS;
  if (!force && fresh) return;
  if (Date.now() - hudOpenedAt < HUD_REOPEN_COOLDOWN_MS) return;
  if (!force && hudAttempts >= HUD_MAX_ATTEMPTS) return;
  hudOpening = true;
  hudAttempts += 1;
  try {
    await openHud();
    hudOpenedAt = Date.now();
    console.info("Sistema: HUD carregada para este participante.");
  } catch (error) {
    console.error("Sistema: não foi possível abrir a HUD.", error);
  } finally {
    hudOpening = false;
  }
}

async function openSheet(): Promise<void> {
  try {
    await openStatus();
  } catch (error) {
    console.error("Sistema: não foi possível abrir a ficha.", error);
  }
}

async function registerStatusAction(): Promise<void> {
  try {
    await OBR.tool.createAction({
      id: STATUS_ACTION_ID,
      icons: [{ icon: statusIcon(), label: "Status do personagem" }],
      // Sempre abre (ou traz para frente) a ficha interativa do jogador.
      onClick: () => {
        void openSheet();
      },
    });
  } catch (error) {
    // A ação já pode existir depois de um recarregamento quente.
    console.warn("Sistema: ação de status já registrada.", error);
  }
}

OBR.onReady(() => {
  void (async () => {
    playerId = await OBR.player.getId();
    await syncProfileName();
    await registerStatusAction();
    await ensureHud(true);

    // Batimento da HUD: se a camada parar de responder, reabrimos.
    OBR.broadcast.onMessage(HUD_ALIVE_CHANNEL, (event: { data: unknown }) => {
      const payload = event.data as { playerId?: string } | undefined;
      // Cada cliente cuida da própria HUD; ignoramos o batimento dos outros.
      if (payload?.playerId && payload.playerId !== playerId) return;
      lastHudAlive = Date.now();
      hudAttempts = 0;
    });

    // Presença da janela de status: evita que a HUD seja reaberta sobre a ficha.
    OBR.broadcast.onMessage(STATUS_ALIVE_CHANNEL, (event: { data: unknown }) => {
      const payload = event.data as { playerId?: string } | undefined;
      if (payload?.playerId && payload.playerId !== playerId) return;
      lastStatusAlive = Date.now();
    });

    // Notificação chegando com a HUD fechada: reabre antes de exibir o pop-up.
    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event: { data: unknown }) => {
      const message = event.data as SystemBroadcast | undefined;
      if (message && typeof message === "object" && message.type === "NOTICE") {
        void ensureHud(true);
      }
    });

    OBR.player.onChange(() => {
      void syncProfileName();
    });

    window.setInterval(() => {
      // Só reabre quando a HUD realmente sumiu (fechada, travada ou recarregada).
      if (lastHudAlive > 0 && Date.now() - lastHudAlive > HUD_STALE_MS) void ensureHud();
    }, 5000);
  })().catch((error) => console.error("Sistema: falha ao iniciar o processo de fundo.", error));
});

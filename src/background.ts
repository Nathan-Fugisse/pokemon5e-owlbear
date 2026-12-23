import OBR from "@owlbear-rodeo/sdk";
import { openHud, openStatus } from "./shared/hud";
import {
  BROADCAST_CHANNEL,
  HUD_ALIVE_CHANNEL,
  PLAYER_NAME_KEY,
  STATUS_ACTION_ID,
  STATUS_ALIVE_CHANNEL,
  STATUS_MODAL_ID,
  type SystemBroadcast,
} from "./shared/types";
import { retry } from "./shared/sdk";
import { rememberRole } from "./shared/room";

/**
 * Política conservadora de recuperação da HUD (2.4.2).
 *
 * A 2.4.0 reabria a camada a cada 12s e também "com força" a cada notificação.
 * Em clientes onde o batimento não chega, isso fazia o modal recarregar em
 * loop — janelas e pop-ups morriam no meio da animação. Agora:
 *  - tolerância maior (25s) antes de considerar a HUD perdida;
 *  - no máximo 2 aberturas automáticas por sessão;
 *  - notificação NUNCA força reabertura (os avisos vão pelos metadados).
 */
const HUD_STALE_MS = 25000;
const HUD_REOPEN_COOLDOWN_MS = 15000;
const HUD_MAX_AUTO_ATTEMPTS = 2;
/** Com a ficha aberta, não abrimos nada por cima. */
const STATUS_GUARD_MS = 10000;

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
 * `startup` é a única abertura que ignora o limite de tentativas automáticas.
 */
async function ensureHud(startup = false): Promise<void> {
  if (hudOpening) return;
  if (Date.now() - lastStatusAlive < STATUS_GUARD_MS) return;
  const alive = lastHudAlive > 0 && Date.now() - lastHudAlive < HUD_STALE_MS;
  if (alive) return;
  if (!startup && hudAttempts >= HUD_MAX_AUTO_ATTEMPTS) return;
  if (Date.now() - hudOpenedAt < HUD_REOPEN_COOLDOWN_MS) return;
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
    playerId = await retry(() => OBR.player.getId(), 5, 500);
    // Guarda o papel em memória para as gravações não dependerem de uma nova
    // ida ao SDK a cada comando do mestre.
    await retry(() => OBR.player.getRole(), 3, 400).then(rememberRole).catch(() => undefined);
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

    // A janela de ficha pedindo para ser fechada: quem abre também fecha.
    // (Em alguns clientes `OBR.modal.close()` chamado de dentro do próprio modal
    // não tem efeito — o botão × parecia morto.)
    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event: { data: unknown }) => {
      const message = event.data as SystemBroadcast | undefined;
      if (!message || typeof message !== "object" || message.type !== "CLOSE_STATUS") return;
      if (message.playerId && message.playerId !== playerId) return;
      void OBR.modal.close(STATUS_MODAL_ID).catch(() => undefined);
      // Libera a guarda para a HUD poder voltar logo depois.
      lastStatusAlive = 0;
    });

    // Notificação chegando: só tentamos abrir a HUD se ela NUNCA respondeu.
    // Com a HUD viva, o pop-up chega normalmente e reabrir só causaria pisca.
    OBR.broadcast.onMessage(BROADCAST_CHANNEL, (event: { data: unknown }) => {
      const message = event.data as SystemBroadcast | undefined;
      if (message && typeof message === "object" && message.type === "NOTICE" && lastHudAlive === 0) {
        void ensureHud();
      }
    });

    OBR.player.onChange(() => {
      void syncProfileName();
    });

    window.setInterval(() => {
      // Reabertura automática limitada: no máximo 2 vezes por sessão.
      if (hudAttempts >= HUD_MAX_AUTO_ATTEMPTS) return;
      if (lastHudAlive > 0 && Date.now() - lastHudAlive <= HUD_STALE_MS) return;
      void ensureHud();
    }, 10000);
  })().catch((error) => console.error("Sistema: falha ao iniciar o processo de fundo.", error));
});

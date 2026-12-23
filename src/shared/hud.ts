import OBR from "@owlbear-rodeo/sdk";
import { HUD_MODAL_ID, STATUS_MODAL_ID } from "./types";

export { HUD_MODAL_ID, STATUS_MODAL_ID };

async function closeQuietly(id: string): Promise<void> {
  try {
    await OBR.modal.close(id);
  } catch {
    // A janela pode não existir (primeira execução, recarga ou fechamento manual).
  }
}

/**
 * Camada holográfica em tela cheia.
 *
 * `disablePointerEvents: true` é obrigatório: sem essa flag o iframe cobre o
 * tabuleiro e engole todos os cliques. Por isso nada dentro da HUD é clicável —
 * os controles do jogador vivem na central (popover) e na janela de Status.
 */
export async function openHud(): Promise<void> {
  await closeQuietly(HUD_MODAL_ID);
  await OBR.modal.open({
    id: HUD_MODAL_ID,
    url: "/hud.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
}

/** Janela interativa da ficha (botão STATUS). Recebe cliques normalmente. */
export async function openStatus(): Promise<void> {
  const modal = {
    id: STATUS_MODAL_ID,
    url: "/status.html",
    width: 430,
    height: 620,
    hideBackdrop: true,
    hidePaper: true,
  };
  await closeQuietly(STATUS_MODAL_ID);
  try {
    await OBR.modal.open(modal);
  } catch (error) {
    // Alguns clientes aceitam apenas uma janela por extensão: libera a HUD
    // antes de abrir a ficha (o batimento a reabre quando o jogador fechar).
    console.warn("Sistema: abrindo a ficha depois de liberar a HUD.", error);
    await closeQuietly(HUD_MODAL_ID);
    await OBR.modal.open(modal);
  }
}

export async function closeStatus(): Promise<void> {
  await closeQuietly(STATUS_MODAL_ID);
}

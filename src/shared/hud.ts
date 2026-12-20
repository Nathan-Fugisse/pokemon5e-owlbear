import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID } from "./types";

export const HUD_MODAL_ID = `${EXTENSION_ID}/hud-overlay`;

/** Abre ou recria a camada da HUD. Pode ser chamado pelo background ou pelo painel. */
export async function openHud(): Promise<void> {
  try {
    await OBR.modal.close(HUD_MODAL_ID);
  } catch {
    // É normal não existir uma HUD aberta na primeira inicialização.
  }

  await OBR.modal.open({
    id: HUD_MODAL_ID,
    url: "/hud.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    // Os elementos visuais controlam pointer-events individualmente no CSS:
    // janelas recebem interação; o restante da tela continua click-through.
    disablePointerEvents: false,
  });
}

import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID, PLAYER_NAME_KEY } from "./shared/types";

const HUD_MODAL_ID = `${EXTENSION_ID}/hud-overlay`;
let opening = false;
let opened = false;

async function openHud(): Promise<void> {
  if (opening || opened || !OBR.isAvailable) return;
  opening = true;
  try {
    try {
      const profileName = (await OBR.player.getName()).trim();
      if (profileName) await OBR.player.setMetadata({ [PLAYER_NAME_KEY]: profileName });
    } catch (error) {
      // Falha na sincronização do nome não deve impedir a HUD de abrir.
      console.warn("Sistema: não foi possível sincronizar o nome do perfil.", error);
    }

    // HUD informativa: o modal não captura mouse/toque e não bloqueia o tabuleiro.
    await OBR.modal.open({
      id: HUD_MODAL_ID,
      url: "/hud.html",
      fullScreen: true,
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: true,
    });
    opened = true;
    console.info("Sistema: HUD carregada para este participante.");
  } catch (error) {
    console.error("Sistema: não foi possível abrir a HUD.", error);
  } finally {
    opening = false;
  }
}

OBR.onReady(() => {
  void openHud();
});

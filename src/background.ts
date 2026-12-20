import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID } from "./shared/types";

const HUD_MODAL_ID = `${EXTENSION_ID}/hud-overlay`;
let opening = false;
let opened = false;

async function openHud(): Promise<void> {
  if (opening || opened || !OBR.isAvailable) return;
  opening = true;
  try {
    // A HUD precisa ocupar a viewport inteira em cada cliente (inclusive o mestre).
    // Uma modal limitada a 520x760 recortava ou escondia painéis fora dessa área.
    await OBR.modal.open({
      id: HUD_MODAL_ID,
      url: "/hud.html",
      fullScreen: true,
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: false,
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

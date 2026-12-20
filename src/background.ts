import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID } from "./shared/types";

const HUD_MODAL_ID = `${EXTENSION_ID}/hud-overlay`;
let opened = false;

async function openHud(): Promise<void> {
  if (opened) return;
  opened = true;
  try {
    await OBR.modal.open({
      id: HUD_MODAL_ID,
      url: "/hud.html",
      width: 520,
      height: 760,
      hideBackdrop: true,
      hidePaper: true,
      disablePointerEvents: false,
    });
  } catch (error) {
    opened = false;
    console.error("Sistema: não foi possível abrir a HUD.", error);
  }
}

OBR.onReady(() => {
  void openHud();
});

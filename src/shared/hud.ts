import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID } from "./types";

export const HUD_MODAL_ID = `${EXTENSION_ID}/hud-overlay`;

/**
 * A fullscreen HUD must never capture pointer input from Owlbear.
 * This modal-level flag is essential: CSS pointer-events alone cannot make
 * events pass through the host iframe.
 */
export async function openHud(): Promise<void> {
  try {
    await OBR.modal.close(HUD_MODAL_ID);
  } catch {
    // The modal may not exist on first launch.
  }

  await OBR.modal.open({
    id: HUD_MODAL_ID,
    url: "/hud.html",
    fullScreen: true,
    hideBackdrop: true,
    hidePaper: true,
    disablePointerEvents: true,
  });
}

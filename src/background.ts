import OBR from "@owlbear-rodeo/sdk";
import { PLAYER_NAME_KEY } from "./shared/types";
import { openHud } from "./shared/hud";

let opening = false;
let opened = false;

async function syncProfileName(): Promise<void> {
  try {
    const profileName = (await OBR.player.getName()).trim();
    if (profileName) {
      const metadata = await OBR.player.getMetadata();
      if (metadata[PLAYER_NAME_KEY] !== profileName) {
        await OBR.player.setMetadata({ [PLAYER_NAME_KEY]: profileName });
      }
    }
  } catch (error) {
    // A sincronização do nome não deve impedir a HUD de abrir.
    console.warn("Sistema: não foi possível sincronizar o nome do perfil.", error);
  }
}

async function initialize(): Promise<void> {
  if (opening || opened) return;
  opening = true;
  try {
    await syncProfileName();
    await openHud();
    opened = true;
    console.info("Sistema: HUD carregada para este participante.");
  } catch (error) {
    // Não marca como aberta: o painel do Owlbear poderá tentar novamente.
    console.error("Sistema: não foi possível abrir a HUD automaticamente.", error);
  } finally {
    opening = false;
  }
}

OBR.onReady(() => {
  void initialize();
  OBR.player.onChange(() => {
    void syncProfileName();
  });
});

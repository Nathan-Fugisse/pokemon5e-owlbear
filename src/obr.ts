// ─── Wrapper fino sobre o SDK oficial do Owlbear Rodeo ─────────────────────
// Apenas métodos documentados em https://docs.owlbear.rodeo/extensions/apis/
import OBR from "@owlbear-rodeo/sdk";
import type { Role } from "./types";

export interface PartyPlayer {
  id: string;
  connectionId: string;
  name: string;
  role: Role;
  color: string;
  metadata: Record<string, unknown>;
}

export type NotifyVariant = "DEFAULT" | "ERROR" | "INFO" | "SUCCESS" | "WARNING";

export function ready(): Promise<void> {
  if (OBR.isReady) return Promise.resolve();
  return new Promise((resolve) => OBR.onReady(resolve));
}

export function playerId(): string {
  return OBR.player.id;
}

export async function connectionId(): Promise<string> {
  return OBR.player.getConnectionId();
}

export async function role(): Promise<Role> {
  return OBR.player.getRole();
}

export async function playerName(): Promise<string> {
  return OBR.player.getName();
}

export async function getParty(): Promise<PartyPlayer[]> {
  const players = await OBR.party.getPlayers();
  return players as unknown as PartyPlayer[];
}

export function onParty(cb: (players: PartyPlayer[]) => void): () => void {
  return OBR.party.onChange((players) => cb(players as unknown as PartyPlayer[]));
}

export async function getRoomMeta(): Promise<Record<string, unknown>> {
  return (await OBR.room.getMetadata()) as Record<string, unknown>;
}

export async function setRoomMeta(update: Record<string, unknown>): Promise<void> {
  await OBR.room.setMetadata(update as never);
}

export function onRoomMeta(cb: (meta: Record<string, unknown>) => void): () => void {
  return OBR.room.onMetadataChange((meta) => cb(meta as Record<string, unknown>));
}

export async function getPlayerMeta(): Promise<Record<string, unknown>> {
  return (await OBR.player.getMetadata()) as Record<string, unknown>;
}

export async function setPlayerMeta(update: Record<string, unknown>): Promise<void> {
  await OBR.player.setMetadata(update as never);
}

export function onPlayerMeta(cb: (meta: Record<string, unknown>) => void): () => void {
  return OBR.player.onChange((player) => {
    cb(((player as unknown as PartyPlayer).metadata ?? {}) as Record<string, unknown>);
  });
}

export async function sendMsg(
  channel: string,
  data: unknown,
  destination: "REMOTE" | "LOCAL" | "ALL" = "REMOTE"
): Promise<void> {
  await OBR.broadcast.sendMessage(channel, data, { destination });
}

export function onMsg(
  channel: string,
  cb: (data: unknown, connectionId: string) => void
): () => void {
  return OBR.broadcast.onMessage(channel, (event) => cb(event.data, event.connectionId));
}

export interface PopoverOpts {
  id: string;
  url: string;
  width: number;
  height: number;
  hidePaper?: boolean;
  disableClickAway?: boolean;
}

export async function openPopover(opts: PopoverOpts): Promise<void> {
  await OBR.popover.open(opts as never);
}

export async function closePopover(id: string): Promise<void> {
  await OBR.popover.close(id);
}

export async function setPopoverSize(id: string, width: number, height: number): Promise<void> {
  await OBR.popover.setWidth(id, width);
  await OBR.popover.setHeight(id, height);
}

export async function notify(message: string, variant: NotifyVariant = "INFO"): Promise<void> {
  await OBR.notification.show(message, variant);
}

export async function setBadge(text: string | undefined, color?: string): Promise<void> {
  await OBR.action.setBadgeText(text);
  if (color) await OBR.action.setBadgeBackgroundColor(color);
}

export async function setActionSize(width: number, height: number): Promise<void> {
  await OBR.action.setWidth(width);
  await OBR.action.setHeight(height);
}

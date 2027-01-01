import { type Controller, useDLE, useQuery } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import { appSite } from '@/files/basePath';
import { fetchOk } from '@/files/fetchOk';
import {
  parsePlayers,
  pretrainedId,
  type PretrainedPlayer,
  readPlayerFile,
} from '@/profile/pretrained';
import type { ProfileId } from '@/profile/profile';

import { takeInProfile } from './profiles';
import { getSavedPlayer, keepPlayer } from './savedPlayers';
import { NoRoomError } from './training';

/** Where the site has the players to download: public/players/, which no app or page comes with. */
const folder = () => `${appSite()}/players/`;

/** The players the app offers already trained, each in its newest version (src/profile/pretrained.ts). */
export const getPlayers = new Endpoint(
  async () => parsePlayers(await (await fetchOk(`${folder()}index.json`)).text()),
  // A new version comes out every few months: each visit looks once, and again after a while.
  { name: 'getPlayers', dataExpiryLength: 60 * 60 * 1000 },
);

/** What of a pretrained player can be had: the version on the device, and a newer one, or any where it has none. */
export function usePlayerVersions(id: ProfileId) {
  const { data } = useDLE(getSavedPlayer, id);
  const { data: players } = useDLE(getPlayers);
  const listed = players?.find(({ name }) => name === id.name);
  const saved = data?.player;
  return {
    /** Undefined too until the device has answered (`isKnown`). */
    saved,
    isKnown: !!data,
    newer: data && listed && listed.version > (saved?.version ?? 0) ? listed : undefined,
  };
}

/** How the download of a pretrained player goes, or how it ended. Kept while the app runs. */
export class PlayerDownload extends Entity {
  /** Whose (`PretrainedPlayer`). */
  readonly name: string = '';
  /** How much has arrived, in whole percent; undefined once it ended. */
  readonly percent: number | undefined = undefined;
  readonly failure: 'noRoom' | 'other' | undefined = undefined;

  pk() {
    return this.name;
  }

  static key = 'PlayerDownload';
}

export const usePlayerDownload = ({ name }: Pick<PretrainedPlayer, 'name'>) =>
  useQuery(PlayerDownload, { name });

/** Those on their way: a second press doesn't start another. */
const running = new Set<string>();

/**
 * Downloads `player` and keeps them on the device, in the place of any earlier version, whatever
 * screen shows meanwhile (`PlayerDownload`). Answers whether it did.
 */
export async function downloadPlayer(ctrl: Controller, player: PretrainedPlayer): Promise<boolean> {
  const { name } = player;
  if (running.has(name)) return false;
  running.add(name);
  const report = (now: Partial<Pick<PlayerDownload, 'percent' | 'failure'>>) =>
    ctrl.set(PlayerDownload, { name }, { name, percent: undefined, failure: undefined, ...now });
  report({ percent: 0 });
  try {
    const response = await fetchOk(`${folder()}${player.file}.bin`);
    const file = await bytesOf(response, player.bytes, (percent) => report({ percent }));
    await keepPlayer(player, readPlayerFile(file)).catch((cause: unknown) => {
      throw new NoRoomError(cause);
    });
    await takeInProfile(ctrl, pretrainedId(player));
    report({});
    return true;
  } catch (error) {
    console.error(error);
    report({ failure: error instanceof NoRoomError ? 'noRoom' : 'other' });
    // A newer version may have taken the place of this one's file.
    await ctrl.expireAll(getPlayers);
    return false;
  } finally {
    running.delete(name);
  }
}

/** The body of `response`, telling each whole percent of `size` as it arrives. */
async function bytesOf(
  response: Response,
  size: number,
  onPercent: (percent: number) => void,
): Promise<ArrayBuffer> {
  const reader = response.body?.getReader();
  const file = new Uint8Array(size);
  let at = 0;
  if (!reader) {
    // React Native's fetch gives no stream.
    const whole = await response.arrayBuffer();
    if (whole.byteLength !== size) throw new Error(`Got ${whole.byteLength} bytes, not ${size}`);
    return whole;
  }
  for (let shown = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) throw new Error(`Got more than ${size} bytes`);
    file.set(value, at);
    at += value.length;
    const percent = Math.floor((100 * at) / size);
    if (percent > shown) onPercent((shown = percent));
  }
  if (at !== size) throw new Error(`Got ${at} bytes, not ${size}`);
  return file.buffer;
}

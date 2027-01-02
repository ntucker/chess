import { type Controller, useDLE, useQuery } from '@data-client/react';
import { Endpoint, Entity } from '@data-client/rest';

import { appSite } from '@/files/basePath';
import { fetchOk } from '@/files/fetchOk';
import {
  parsePlayers,
  PLAYERS_FORMAT,
  pretrainedId,
  type PretrainedPlayer,
} from '@/profile/pretrained';
import type { ProfileId } from '@/profile/profile';

import { NoRoomError } from './keeping';
import { takeInProfile } from './profiles';
import { getSavedPlayer, keepPlayer, knownPlayer, type PlayerFiles } from './savedPlayers';

/** Where the site has the players to download: public/players/, which no app or page comes with. */
const folder = () => `${appSite()}/players/${PLAYERS_FORMAT}/`;

/** The players the app offers already trained, each in its newest version (src/profile/pretrained.ts). */
export const getPlayers = new Endpoint(
  // Not an older list from the browser's cache: the files it names are gone once there are newer ones.
  async () =>
    parsePlayers(await (await fetchOk(`${folder()}index.json`, { cache: 'no-cache' })).text()),
  // A new version comes out every few months: each visit looks once, and again after a while.
  // The list there stays when asking again fails.
  { name: 'getPlayers', dataExpiryLength: 60 * 60 * 1000, errorPolicy: () => 'soft' as const },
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
 * screen shows meanwhile (`PlayerDownload`). Answers whether it did: not where it failed, or they
 * were removed meanwhile.
 */
export async function downloadPlayer(ctrl: Controller, player: PretrainedPlayer): Promise<boolean> {
  const { name } = player;
  if (running.has(name)) return false;
  running.add(name);
  const report = (now: Partial<Pick<PlayerDownload, 'percent' | 'failure'>>) =>
    ctrl.set(PlayerDownload, { name }, { name, percent: undefined, failure: undefined, ...now });
  const id = pretrainedId(player);
  const before = knownPlayer(id);
  report({ percent: 0 });
  try {
    const files = await filesOf(player, (percent) => report({ percent }));
    const isKept = await keepPlayer(player, files, before);
    if (isKept) await takeInProfile(ctrl, id);
    report({});
    return isKept;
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

/** Downloads the files of `player`, telling how much has arrived as it does. Once one fails, the other stops too. */
async function filesOf(
  { file, bytes }: PretrainedPlayer,
  onPercent: (percent: number) => void,
): Promise<PlayerFiles> {
  let got = 0;
  let shown = 0;
  const stop = new AbortController();
  const onBytes = (count: number) => {
    if (stop.signal.aborted) return;
    got += count;
    const percent = Math.min(Math.floor((100 * got) / bytes), 100);
    if (percent >= shown + STEP) onPercent((shown = percent));
  };
  const [network, games] = await Promise.all(
    [`${file}.bin`, `${file}-games.json`].map(async (name) =>
      bytesOf(await fetchOk(folder() + name, { signal: stop.signal }), onBytes),
    ),
  ).catch((error) => {
    stop.abort();
    throw error;
  });
  if (network.byteLength + games.byteLength !== bytes) {
    throw new Error(
      `${file}: got ${network.byteLength} and ${games.byteLength} bytes, not ${bytes}`,
    );
  }
  return { network, games };
}

/** How many percent apart a download tells of itself: each time draws the page again. */
const STEP = 5;

/** The body of `response`, telling how many bytes come each time some do. */
async function bytesOf(response: Response, onBytes: (count: number) => void): Promise<ArrayBuffer> {
  const reader = response.body?.getReader();
  // React Native's own fetch gives no stream.
  if (!reader) return response.arrayBuffer();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onBytes(value.length);
  }
  // React Native makes no Blob of bytes, which would join them.
  const whole = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return whole.buffer;
}

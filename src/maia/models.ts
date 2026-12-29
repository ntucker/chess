import { assetBytes } from '@/files/assetBytes';

import type { MaiaRating } from './ratings';

/** Where a network comes from: one of Maia's, or one tuned to a person (src/resources/training.ts). */
export interface NetworkSource {
  /** Names its weights, which never change: a network tuned further gets another. */
  readonly id: string;
  /** Reads its .bin file (`startNetwork`): new bytes at each call, which the caller may transfer to a worker. */
  readonly read: () => Promise<ArrayBuffer>;
}

/** Maia's networks, by the rating of the players each was trained on. */
/* eslint-disable @typescript-eslint/no-require-imports -- Metro bundles an asset for each static require. */
const MODELS = {
  1100: require('@/assets/maia/maia-1100.bin'),
  1200: require('@/assets/maia/maia-1200.bin'),
  1300: require('@/assets/maia/maia-1300.bin'),
  1400: require('@/assets/maia/maia-1400.bin'),
  1500: require('@/assets/maia/maia-1500.bin'),
  1600: require('@/assets/maia/maia-1600.bin'),
  1700: require('@/assets/maia/maia-1700.bin'),
  1800: require('@/assets/maia/maia-1800.bin'),
  1900: require('@/assets/maia/maia-1900.bin'),
} as const satisfies Record<MaiaRating, number>;
/* eslint-enable @typescript-eslint/no-require-imports */

/** The network of Maia's for people of `rating`. */
export const maiaNetwork = (rating: MaiaRating): NetworkSource => ({
  id: `maia-${rating}`,
  read: () => assetBytes(MODELS[rating]),
});

/** The ratings Maia has a network for, lowest first: each was trained on players of that rating. */
export const MAIA_RATINGS = [1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900] as const;

export type MaiaRating = (typeof MAIA_RATINGS)[number];

/** Whether `value` is a rating Maia has a network for. */
export const isMaiaRating = (value: unknown): value is MaiaRating =>
  (MAIA_RATINGS as readonly unknown[]).includes(value);

/** The network nearest `strength`, a lichess rating: the higher of two as near. */
export const nearestMaia = (strength: number): MaiaRating =>
  MAIA_RATINGS.reduce((near, rating) =>
    Math.abs(rating - strength) <= Math.abs(near - strength) ? rating : near,
  );

/** The network for a lichess rating band from `band` (200 wide, the top one open-ended): the one nearest its middle. */
export const maiaForBand = (band: number): MaiaRating => nearestMaia(band + 100);

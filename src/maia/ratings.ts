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

/**
 * How often players of `rating` really make a mistake its network gives a
 * share of `RARE_SHARE` or more: the part of that share to count, 0.91 at 1100
 * down to 0.59 at 1900. The network has no search, so it takes a bad move for
 * a good one more often than they do. Fitted on 6,537 positions of 2,903
 * lichess games of late 2026, where it is the same after sacrifices as after
 * other moves (0.74 and 0.77 at 1500).
 */
export const mistakesMade = (rating: MaiaRating) => 0.75 - (0.16 * (rating - 1500)) / 400;

/** The network for a lichess rating band from `band` (200 wide, the top one open-ended): the one nearest its middle. */
export const maiaForBand = (band: number): MaiaRating => nearestMaia(band + 100);

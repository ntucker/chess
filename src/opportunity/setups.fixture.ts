/**
 * Answers for the set-up tests: the Stafford after 4...dxc6, where Black's
 * 5...Bc5 sets up 6.Bg5?, which walks into mate.
 */
import { type Analysis, SKETCH_DEPTH } from '@/evaluation/evaluation';
import { sanToUci } from '@/game/replay';

import { MIN_GAMES } from './limits';
import { at, emptyEstimate, evaluation, type Lines, search } from './opportunity.fixture';
import { type Answers, type MoveCounts, repliesFrom, type Spot } from './walk';

/** Answers built position by position (`games` played there, a search's `lines`), on top of `base`'s. */
export function answering(base?: {
  readonly counts: ReadonlyMap<string, MoveCounts>;
  readonly searches: ReadonlyMap<string, Analysis>;
}) {
  const counts = new Map<string, MoveCounts>(base?.counts);
  const searches = new Map<string, Analysis>(base?.searches);
  const games = (sans: string, played: Record<string, number>) => {
    const { pos, key } = at(sans);
    counts.set(
      key,
      Object.fromEntries(Object.entries(played).map(([san, n]) => [sanToUci(pos, san)!, n])),
    );
  };
  const lines = (sans: string, ranked: Lines) =>
    searches.set(at(sans).key, search(sans, ranked, true));
  const answers: Answers = {
    replies: ({ key }: Spot) => repliesFrom(key, counts.get(key) ?? {}, MIN_GAMES),
    estimate: emptyEstimate,
    analysis: ({ key }: Spot) => searches.get(key) ?? NO_MOVE,
  };
  return { counts, searches, games, lines, answers };
}

const NO_MOVE: Analysis = {
  lines: [{ evaluation: evaluation(0.5) }],
  depth: SKETCH_DEPTH,
  final: true,
};

const stafford = answering();
const { games, lines } = stafford;

// The Stafford after 4...dxc6, for Black: 5.d3 (60%) and Black's 5...Bc5
// enter a position where 30% of White players play 6.Bg5, which walks into
// mate. 5...Be7 is a worse move Black may also play (still 40% against best
// defence); 5...h6 falls under the gambit floor. Positions not listed have
// no games and a search that names no move.
export const OPENING = 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6';
games(OPENING, { d3: 600, Nc3: 400 });
lines(OPENING, [['d3', 0.6]]);
lines(`${OPENING} d3`, [
  ['Bc5', 0.55],
  ['Be7', 0.6],
  ['h6', 0.75],
]);
games(`${OPENING} d3 Bc5`, { Be2: 700, Bg5: 300 });
lines(`${OPENING} d3 Bc5`, [['Be2', 0.55]]);
lines(`${OPENING} d3 Bc5 Bg5`, [['Nxe4', '#-3']]);
games(`${OPENING} d3 Be7`, { Be2: 1000 });
lines(`${OPENING} d3 Be7`, [['Be2', 0.6]]);

export const known = stafford.answers;

/** The set-up's best defence, 6.Be2. */
export const BE2 = `${OPENING} d3 Bc5 Be2`;
const past = answering(stafford);
past.lines(BE2, [['h5', 0.55]]);
past.games(`${BE2} h5`, { c3: 600, 'O-O': 400 });
past.lines(`${BE2} h5`, [['c3', 0.55]]);
past.lines(`${BE2} h5 O-O`, [['Ng4', '#-4']]);
/** `known`, and a second set-up past 6.Be2: Black's 6...h5, where 40% of White players castle into mate. */
export const deeper = past.answers;

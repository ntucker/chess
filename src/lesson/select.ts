/**
 * Reading the lesson tree: where a position stands in the guide, and the
 * guide's moves there (the candidate moves) in the order the screen lists
 * them. Pure functions over the lesson file, like the rest of src/lesson/.
 */
import type { Chess } from 'chessops/chess';
import type { SquareName } from 'chessops/types';

import type { BookLabel, BookLabels } from '@/analysis/quality';
import { type AnalysisLine, type MoveChange, moveChange } from '@/evaluation/evaluation';
import { parsePositionKey, playLine, playMove, positionKey } from '@/game/replay';
import { describeOpponent, isMaia, type Opponent } from '@/opponent/opponent';

import {
  type Lesson,
  type LessonMove,
  type LessonPosition,
  type PositionKey,
  ratingBandIndex,
  bandRatings,
  type Uci,
  type Variation,
  type VariationId,
} from './lesson';
import { bandShare } from './share';

/**
 * Where a position stands in the guide. `inside`: the guide has moves here.
 * `end`: the guide has notes here but no moves, so a line of it ends here.
 * `beyond`: the guide doesn't know the position. Past `inside`, the
 * opponent engine plays and Stockfish's top moves are listed.
 */
export type GuidePosition =
  | { readonly place: 'inside' | 'end'; readonly entry: LessonPosition }
  | { readonly place: 'beyond' };

export function guidePosition(lesson: Lesson, key: PositionKey): GuidePosition {
  const entry = lesson.positions[key] as LessonPosition | undefined;
  if (!entry) return { place: 'beyond' };
  return { place: entry.moves.length ? 'inside' : 'end', entry };
}

/** One of the guide's moves at a position, with what its list row shows. */
export interface Candidate {
  /** The move as the lesson file stores it: book flag, risk, notes. */
  readonly move: LessonMove;
  readonly san: string;
  readonly from: SquareName;
  /** Where the piece lands; the king's square for castling. */
  readonly to: SquareName;
  /** The position the move leads to. */
  readonly next: PositionKey;
  /**
   * The variation the move leads into (`lineVariationId`). A guide move counts
   * the position it is played from, so one that ends its line stays in that
   * variation; a move of Stockfish's counts only `next`, so it has none when
   * it leads beyond the guide.
   */
  readonly variation?: VariationId;
  /**
   * The move's share of the candidates' games in the band, from 0 to 1;
   * undefined when the band has no games for this move or for any of them.
   */
  readonly share?: number;
  /**
   * An opponent's move played under `RARE_SHARE` of the time, in a long list
   * (see `rareLast`): the list shows it only when asked, and the board's
   * arrows only while its piece is dragged.
   */
  readonly rare?: boolean;
  /**
   * How the move changes the position for the learner, on a row of
   * Stockfish's top moves (`engineCandidates`), which only these rows have.
   */
  readonly engine?: MoveChange;
}

/**
 * An opponent's candidate played less often than this, as a share of the
 * candidates' games, is rare. A study can give twenty rare replies a line
 * each, and listing them all buries the few that are played.
 */
export const RARE_SHARE = 0.05;

/** The most played this many candidates are never rare, so a short list hides nothing. */
export const ALWAYS_LISTED = 5;

/**
 * Fewer rare candidates than this are listed anyway: the row that shows
 * them on request would save too little room to be worth a click.
 */
export const FEWEST_RARE = 3;

/** The candidate to look at first: the book move, or else the most played. */
export const mainCandidate = (candidates: readonly Candidate[]): Candidate | undefined =>
  candidates.find(({ move }) => move.book) ?? candidates[0];

/**
 * The guide's moves at `key`, most played in `band` first (an index into
 * `LessonMove.games`). Moves without counts follow those with counts; ties,
 * and moves without counts, keep the file's order, which puts the main line
 * first. Empty unless `key` is inside the guide. On the opponent's turn the
 * rare ones are marked and come last (`rareLast`).
 */
export function candidates(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
): Candidate[] {
  const guide = guidePosition(lesson, key);
  const pos = guide.place === 'inside' ? parsePositionKey(key) : undefined;
  if (guide.place !== 'inside' || !pos) return [];

  const share = bandShare(guide.entry, band);
  const rows = guide.entry.moves.map((move): Candidate => {
    const row = candidateRow(pos, move);
    // checkLesson proves every guide move legal, so this is a broken file.
    if (!row) throw new Error(`Guide move ${move.uci} is illegal in ${key}`);
    return { ...row, variation: lineVariationId(lesson, [key, row.next]), share: share(move) };
  });
  // Shares at one position share a denominator, so this is by count. Array.sort is stable, so
  // equal counts keep the file's order.
  rows.sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
  return pos.turn === lesson.side ? rows : rareLast(rows);
}

/**
 * Stockfish's top moves at `key` as rows of their own, best first, listed
 * where the guide has no candidates. A move that leads back into the guide
 * names its variation, as a guide move does. Each row says how its move
 * changes the position (the first line's evaluation) for the learner, on
 * either side's turn (`moveChange`), so the best move reads "0.0". Example:
 * beyond the guide after 1.e4 c6 2.Qh5, Stockfish's g8f6 is the row Nf6, and
 * for a Black learner a move a pawn worse than the best reads "\u22121.0".
 */
export function engineCandidates(
  lesson: Lesson,
  key: PositionKey,
  top: readonly AnalysisLine[],
): Candidate[] {
  const pos = parsePositionKey(key);
  if (!pos) return [];
  return top.flatMap(({ uci, evaluation }) => {
    const row = uci && candidateRow(pos, { uci });
    if (!row) return [];
    const variation = lineVariationId(lesson, [row.next]);
    return [{ ...row, variation, engine: moveChange(top[0].evaluation, evaluation, lesson.side) }];
  });
}

/** `move` played at `pos`: the row's move, squares and where it leads, or undefined if illegal. */
function candidateRow(
  pos: Chess,
  move: LessonMove,
): Pick<Candidate, 'move' | 'san' | 'from' | 'to' | 'next'> | undefined {
  const after = pos.clone();
  const played = playMove(after, move.uci);
  if (!played) return undefined;
  const { san, from, to } = played;
  return { move, san, from, to, next: positionKey(after) };
}

/**
 * The opponent's `rows`, most played first, with the rare ones marked and
 * moved last. A row past the first `ALWAYS_LISTED` is rare under `RARE_SHARE`,
 * unless it has no counts or is a marked mistake (a trap to show), and only
 * when at least `FEWEST_RARE` are.
 */
function rareLast(rows: readonly Candidate[]): Candidate[] {
  const isRare = ({ move, share }: Candidate, n: number) =>
    n >= ALWAYS_LISTED && share !== undefined && share < RARE_SHARE && !move.mistake;
  const marked = rows.map((row, n) => (isRare(row, n) ? { ...row, rare: true } : row));
  if (marked.filter(({ rare }) => rare).length < FEWEST_RARE) return [...rows];
  return [...marked.filter(({ rare }) => !rare), ...marked.filter(({ rare }) => rare)];
}

/** `uci` as the guide stores it at `key`, or undefined if it isn't a guide move there. */
export const guideMove = (lesson: Lesson, key: PositionKey, uci: Uci): LessonMove | undefined =>
  lesson.positions[key]?.moves.find((move) => move.uci === uci);

/** `move`'s label where the lesson books it: the guide's book move, or an opportunity's (`found`). */
export const bookLabel = (move: LessonMove | undefined): BookLabel | undefined =>
  move?.book ? (move.found ? 'opportunity' : 'book') : undefined;

/** Each move of `line`'s `bookLabel` where it was played, undefined where it isn't a book move. */
export function bookMoves(lesson: Lesson, line: readonly Uci[]): BookLabels {
  const keys = lineKeys(line);
  return line.map((uci, n) => bookLabel(guideMove(lesson, keys[n], uci)));
}

/**
 * Which popularity band "most common" reads for `opponent`: the highest band
 * at or below its rating (1500 reads 1400; an engine reads by its estimate).
 * Undefined when the lesson has no counts.
 */
export function opponentBand(lesson: Lesson, opponent: Opponent): number | undefined {
  if (!lesson.popularity) return undefined;
  return ratingBandIndex(lesson.popularity.ratingBands, describeOpponent(opponent).rating);
}

/** `words` read as a list: "blitz, rapid and classical". */
const listed = (words: readonly string[]): string =>
  words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? '');

/**
 * Whose games a candidate's share counts, for `opponent`, in words for a
 * tooltip: the players in `opponentBand` (`bandPlayers`), and the speeds
 * counted. Undefined when the lesson has no counts.
 */
export function shareSource(lesson: Lesson, opponent: Opponent): string | undefined {
  const players = bandPlayers(lesson, opponent);
  if (!lesson.popularity || !players) return undefined;
  const { speeds } = lesson.popularity;
  const games = speeds.length ? ` in ${listed(speeds)} games` : '';
  const { name, rating } = describeOpponent(opponent);
  const why = isMaia(opponent)
    ? `the band for your opponent's ${opponent}`
    : `the highest band at or below ${name}'s estimated ${rating}`;
  return `Percentages: how often ${players} play each move${games}. That's ${why}.`;
}

/**
 * The players `opponentBand` counts, in words: "Lichess players rated
 * 1400–1599" (1500's band), or "rated 1800 and up" for the top band
 * (Patricia's and Stockfish's). Undefined when the lesson has no counts.
 */
export function bandPlayers(lesson: Lesson, opponent: Opponent): string | undefined {
  const band = opponentBand(lesson, opponent);
  if (!lesson.popularity || band === undefined) return undefined;
  return `Lichess players rated ${bandRatings(lesson.popularity.ratingBands, band)}`;
}

/** A variation with its id. */
export interface VariationOf extends Variation {
  readonly id: VariationId;
}

/** The variation `id` and its ancestors, the opening itself first. */
export function variationPath(lesson: Lesson, id: VariationId): VariationOf[] {
  const path: VariationOf[] = [];
  for (let at: VariationId | undefined = id; at !== undefined; at = lesson.variations[at]?.parent) {
    path.unshift({ id: at, ...lesson.variations[at] });
  }
  return path;
}

/**
 * A variation's name without a leading "<group>: " that names one of the
 * variations it is read within: within the Advance Variation, "Advance
 * Variation: Tal Variation" is "Tal Variation". A study names a sub-line
 * with its group so the name stands alone; beside the group, that repeats it.
 */
export function nameWithin(name: string, within: readonly Variation[]): string {
  const group = within.findLast((variation) => name.startsWith(`${variation.name}: `));
  return group ? name.slice(group.name.length + 2) : name;
}

/**
 * A variation's name in a caption beside the board on `path`, without a group
 * only where a narrow page's header shows that group too: the line or its
 * parent (a phone hides the panel's path).
 */
export function captionName(name: string, path: readonly Variation[]): string {
  return nameWithin(name, path.slice(-2));
}

/** The names along a `variationPath`, each without what the ones before it say (`nameWithin`). */
export function pathNames(path: readonly Variation[]): string[] {
  return path.map(({ name }, at) => nameWithin(name, path.slice(0, at)));
}

/**
 * The variation a line is in at its last position: that position's, or past
 * the guide's entries, that of the last guide position it passed. A line's
 * last guide move often lands on no entry (shipped files keep none for a
 * line's end), so it stays in the variation it was played in.
 */
export function lineVariationId(
  lesson: Lesson,
  keys: readonly PositionKey[],
): VariationId | undefined {
  const last = keys.findLast((key) => lesson.positions[key]);
  return last && lesson.positions[last].variation;
}

/** `lineVariationId` as a `variationPath`, the opening itself first. */
export function lineVariation(lesson: Lesson, keys: readonly PositionKey[]): VariationOf[] {
  const id = lineVariationId(lesson, keys);
  return id ? variationPath(lesson, id) : [];
}

/** The key of each position in `line`: index `n` is the position after `n` moves. */
export function lineKeys(line: readonly Uci[]): PositionKey[] {
  return Array.from(playLine(line), ({ key }) => key);
}

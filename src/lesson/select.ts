/**
 * Reading the lesson tree: where a position stands in the guide, and the
 * moves there (the candidates: the guide's, and against a person their own)
 * in the order the screen lists them. Pure functions over the lesson file, like the rest of src/lesson/.
 */
import type { Chess } from 'chessops/chess';
import type { SquareName } from 'chessops/types';

import type { BookLabel } from '@/analysis/quality';
import type { AnalysisLine } from '@/evaluation/evaluation';
import { keyPast, keyTurn, parsePositionKey, playLine, playMove, positionKey } from '@/game/replay';
import { bandRatings, RATING_BANDS } from '@/lichess/explorer';
import type { MaiaRating } from '@/maia/ratings';
import { describeOpponent, isMaia, type Opponent } from '@/opponent/opponent';
import { estimateSource, type LiveShares, type ReplySource } from '@/opportunity/walk';
import { type Guess, type GuessedMoves, likely, likelyAtLevel } from '@/profile/habits';
import { gamesIn, type PlayedMove } from '@/profile/moves';
import { listed } from '@/words';

import {
  type Lesson,
  type LessonMove,
  type LessonPosition,
  type PositionKey,
  ratingBandIndex,
  RISKS,
  type SetupMove,
  type SetupNode,
  type Uci,
  type Variation,
  type VariationId,
} from './lesson';
import { guideKnows, impliedEnds } from './impliedEnds';
import { bandShare, bandShares, moveGames, positionGames } from './share';

/**
 * The guide's entry at `key` when it has moves there (the position is inside
 * the guide), else undefined. Shipped files keep no entry for a line's last
 * position, so where a line ends comes from the guide's moves that lead
 * there (`linePlace`), not from this.
 */
export function entryWithMoves(lesson: Lesson, key: PositionKey): LessonPosition | undefined {
  const entry = lesson.positions[key] as LessonPosition | undefined;
  return entry?.moves.length ? entry : undefined;
}

/** A move a list shows at a position, the guide's or not, with what its row shows. */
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
   * The variation a guide move leads into: `next`'s, or where `next` has no
   * entry (the move ends its line), the variation it is played in. Any other
   * row has none here: `rowVariation` looks it up.
   */
  readonly variation?: VariationId;
  /**
   * The move's share of the candidates' games in the band, from 0 to 1;
   * undefined when the band has no games for this move or for any of them.
   * Against a person who has games from the position, of theirs instead, or
   * where they have none, how likely they are to play it (`guessed`).
   */
  readonly share?: number;
  /** Whose replies `share` estimates, where it isn't a count of the band's games (`estimatedBy`). */
  readonly sharedBy?: ReplySource;
  /**
   * Against a person who has games from the position (`LessonView.theirs`): in
   * how many they played the move, 0 for one they never played (the guide's, or common at their level).
   */
  readonly theirGames?: number;
  /** Whether `share` is a guess of how likely the person is to play the move, where they have no game from the position. */
  readonly guessed?: true;
  /** With `theirGames` or `guessed`, how often players at the person's level play the move, to compare; none where nothing counts it. */
  readonly atLevel?: LevelShare;
  /**
   * An opponent's move played under `RARE_SHARE` of the time, in a long list
   * (see `rareLast`): the list shows it only when asked, and the board's
   * arrows only while its piece is dragged.
   */
  readonly rare?: boolean;
  /** A row of Stockfish's top moves (`engineCandidates`), not the guide's. */
  readonly engine?: true;
}

/** How often players in the opponent's band play a move, and whose replies estimate that where it isn't a count of their games. */
export type LevelShare = Required<Pick<Candidate, 'share'>> & Pick<Candidate, 'sharedBy'>;

/** Whether `row` is the guide's move, which alone has a variation (`Candidate.variation`), not one only a person's games add. */
export const isGuideRow = ({ variation }: Candidate) => variation !== undefined;

/** Whether `row` is a move the person played against has never played from here, though they have games. */
export const neverPlayed = ({ theirGames }: Candidate) => theirGames === 0;

/**
 * An opponent's candidate played less often than this, as a share of the
 * candidates' games, is rare. A study can give twenty rare replies a line
 * each, and listing them all buries the few that are played.
 */
export const RARE_SHARE = 0.05;

/**
 * Whether some band plays `move` `RARE_SHARE` or more of the time at `node`,
 * by its games or, where too few reach `node`, by Maia's estimate
 * (`bandShare`): a reply a set-up's tree keeps for the learner (`SetupNode.moves`).
 */
export const isMetReply = ({ games }: Pick<SetupNode, 'games'>, move: SetupMove) =>
  games?.some((_, band) => (bandShare({ games, moves: [move] }, band)(move) ?? 0) >= RARE_SHARE) ??
  false;

/** The most played this many candidates are never rare, so a short list hides nothing. */
export const ALWAYS_LISTED = 5;

/**
 * Fewer rare candidates than this are listed anyway: the row that shows
 * them on request would save too little room to be worth a click.
 */
export const FEWEST_RARE = 3;

/** The candidate to look at first: a person's most played or likeliest, or the book move, or else the most played. */
export const mainCandidate = (candidates: readonly Candidate[]): Candidate | undefined =>
  candidates.find(({ move, theirGames, guessed }) => theirGames || guessed || move.book) ??
  candidates[0];

/**
 * The guide's moves at `key`, most played in `band` first (an index into
 * `LessonMove.games`). Moves without counts follow those with counts; ties,
 * and moves without counts, keep the file's order, which puts the main line
 * first. Where the guide offers several book moves and rates the risk of each,
 * the safest comes first whatever is played: in the Tennison Gambit after
 * 3...Nf6, the safe 4.Bc4 before the sharp 4.d3, which club players choose
 * three times as often. Empty unless `key` is inside the guide. On the
 * opponent's turn the rare ones are marked and come last (`rareLast`).
 *
 * Against a person, `theirs` are the moves they `played` at `key`, most played
 * first, on the opponent's turn: where there are any they come first, the
 * guide's or not, inside the guide or past it, and every share is of their
 * games. Example: they answer with 4.Bc4 in 8 games of 9 and 4.Nc3 in one, and
 * the guide has 4.Nc3 and 4.Nxe5: the list is 4.Bc4, 4.Nc3, then 4.Nxe5. Each
 * keeps what players at their level do (`atLevel`), and once that is asked for
 * live (`level`), their common moves (`COMMON_SHARE`) are listed too. Where they
 * played none, `theirs` can be `guesses` (`likelyFirst`).
 */
export function candidates(
  lesson: Lesson,
  key: PositionKey,
  band: number | undefined,
  theirs?: TheirReplies,
): Candidate[] {
  const pos = parsePositionKey(key);
  if (!pos) return [];
  const rows = guideCandidates(lesson, key, pos, band);
  if (pos.turn === lesson.side) return rows;
  if (!theirs) return rareLast(rows);
  return rareLast(
    'guesses' in theirs ? likelyFirst(pos, theirs, rows) : theirsFirst(pos, theirs, rows),
  );
}

/** What a person plays in a position. */
export type TheirReplies = PlayedReplies | GuessedMoves;

/** The moves they played there, at least one, beside how often players at their `level` play each, once that is asked for. */
interface PlayedReplies {
  readonly played: readonly PlayedMove[];
  readonly level?: LiveShares;
}

/**
 * How often players at the person's level play `row`'s move: as `level` says,
 * so that every row's comes from one source, else as the guide does. Only
 * Maia's estimate, all there is while signed out or where few lichess games
 * reach the position, never replaces a count.
 */
function atLevel(row: Candidate, level: LiveShares | undefined) {
  const own = ownShare(row);
  if (isLessonCount(own) && level?.source.from === 'maia') return own;
  return liveShare(row.move.uci, level) ?? own;
}

/** A move players at the person's level choose at least this often is listed, whoever else plays it. */
const COMMON_SHARE = 0.1;

/**
 * The guide's `rows` at `pos` and the moves common at `level`, with the moves
 * a person `played` there first, then those they never played, the most
 * common at their level first.
 */
function theirsFirst(
  pos: Chess,
  { played, level }: PlayedReplies,
  rows: readonly Candidate[],
): Candidate[] {
  const total = gamesIn(played);
  const counted = (row: Candidate, games: number): Candidate => ({
    ...row,
    share: games / total,
    sharedBy: undefined,
    theirGames: games,
    atLevel: atLevel(row, level),
  });
  const theirs = played.flatMap(({ uci, games }) => {
    const row = rowOf(pos, uci, rows);
    return row ? [counted(row, games)] : [];
  });
  const common = Object.entries(level?.shares ?? {}).flatMap(([uci, share]) =>
    share >= COMMON_SHARE ? [uci] : [],
  );
  const unplayed = [...new Set([...rows.map(({ move }) => move.uci), ...common])]
    .filter((uci) => !played.some((move) => move.uci === uci))
    .flatMap((uci) => {
      const row = rowOf(pos, uci, rows);
      return row ? [counted(row, 0)] : [];
    })
    .sort((a, b) => (b.atLevel?.share ?? -1) - (a.atLevel?.share ?? -1));
  return [...theirs, ...unplayed];
}

/** The guide's row of `uci` among `rows`, or one of its own; none where it is illegal at `pos`. */
const rowOf = (pos: Chess, uci: Uci, rows: readonly Candidate[]): Candidate | undefined =>
  rows.find(({ move }) => move.uci === uci) ?? candidateRow(pos, { uci });

/**
 * All of the guide's `rows` at `pos`, and the moves that a person or players
 * at their level are likely to play there, the likeliest for the person first.
 * Each compares with the level the guess starts from, not the guide's count:
 * against another count a move could stand out that they play like everyone.
 */
function likelyFirst(
  pos: Chess,
  { guesses, rating }: GuessedMoves,
  rows: readonly Candidate[],
): Candidate[] {
  const shown = new Set([
    ...rows.map(({ move }) => move.uci),
    ...likely(guesses).map(({ uci }) => uci),
    ...guesses.filter(likelyAtLevel).map(({ uci }) => uci),
  ]);
  return guesses.flatMap((guess) => {
    const row = shown.has(guess.uci) && rowOf(pos, guess.uci, rows);
    return row ? [guessedRow(row, guess, rating)] : [];
  });
}

/** `row` with how likely a person is to play its move, and players at their level are, as Maia at `rating` estimates it. */
const guessedRow = (row: Candidate, { share, level }: Guess, rating: MaiaRating) => ({
  ...row,
  share,
  sharedBy: undefined,
  guessed: true as const,
  atLevel: { share: level, sharedBy: { from: 'maia', rating } } satisfies LevelShare,
});

/** Whether `share` counts the lesson's games, not another source's or an estimate's. */
export const isLessonCount = (share: Pick<Candidate, 'sharedBy'> | undefined) =>
  !!share && !share.sharedBy;

/** The share the guide has for a row, and whose it is: none where it has none. */
export const ownShare = ({ share, sharedBy }: Candidate): LevelShare | undefined =>
  share === undefined ? undefined : { share, sharedBy };

/** How often `uci` is played by `live`, the shares asked for at a position: a move missing wasn't played, 0. */
export const liveShare = (uci: Uci, live: LiveShares | undefined): LevelShare | undefined =>
  live && { share: live.shares[uci] ?? 0, sharedBy: live.source };

/**
 * Each move's place by risk where a position offers a choice of book moves
 * and the study rates them all: safest first, then the moves that aren't book
 * ones. Elsewhere all share one place, since a move the study left unrated
 * can't be compared.
 */
function riskOrder({ moves }: LessonPosition): (move: LessonMove) => number {
  const choices = moves.filter(({ book }) => book);
  if (choices.length < 2 || !choices.every(({ risk }) => risk)) return () => 0;
  return (move) => (move.book && move.risk ? RISKS.indexOf(move.risk) : RISKS.length);
}

/** The guide's moves at `key`, its position `pos`, by `riskOrder`, then most played in `band` first. */
function guideCandidates(
  lesson: Lesson,
  key: PositionKey,
  pos: Chess,
  band: number | undefined,
): Candidate[] {
  const entry = entryWithMoves(lesson, key);
  if (!entry) return [];

  const shareOf = bandShares(entry, band);
  const maia = estimatedBy(lesson, band);
  const rows = entry.moves.map((move): Candidate => {
    const row = candidateRow(pos, move);
    // checkLesson proves every guide move legal, so this is a broken file.
    if (!row) throw new Error(`Guide move ${move.uci} is illegal in ${key}`);
    const { share, estimated } = shareOf(move);
    return {
      ...row,
      variation: guideMoveVariation(lesson, entry, row.next),
      share,
      sharedBy: estimated && maia,
    };
  });
  const byRisk = riskOrder(entry);
  // Shares at one position share a denominator, so this is by count. Array.sort is stable, so
  // equal counts keep the file's order.
  return rows.sort((a, b) => byRisk(a.move) - byRisk(b.move) || (b.share ?? -1) - (a.share ?? -1));
}

/**
 * Stockfish's top moves at `key` as rows of their own, best first, listed
 * where the guide has no candidates. Which variation a row leads into is
 * looked up only for the rows a list shows (`rowVariation`); its score and
 * badge are Stockfish's verdict, as every judged row's (`useRowVerdicts`).
 * Example: beyond the guide after 1.e4 c6 2.Qh5, Stockfish's g8f6 is the row Nf6.
 */
export function engineCandidates(key: PositionKey, top: readonly AnalysisLine[]): Candidate[] {
  const pos = parsePositionKey(key);
  if (!pos) return [];
  return top.flatMap(({ uci }) => {
    const row = uci && candidateRow(pos, { uci });
    return row ? [{ ...row, engine: true as const }] : [];
  });
}

/**
 * `ucis`, moves at `key` that aren't the guide's there, as rows of their own,
 * in that order; an illegal one makes none. Which variation a row leads
 * into is looked up as for Stockfish's (`rowVariation`).
 */
export function moveCandidates(key: PositionKey, ucis: readonly Uci[]): Candidate[] {
  const pos = parsePositionKey(key);
  return pos ? ucis.flatMap((uci) => candidateRow(pos, { uci }) ?? []) : [];
}

/**
 * The variation a guide move played at `entry` leads into, at `next`: `next`'s,
 * or where the file keeps no entry for `next` (the move ends its line), the
 * variation it is played in. Exact without `impliedEnds`, which a guide move
 * never needs: the end's variations always hold `entry`'s.
 */
export const guideMoveVariation = (lesson: Lesson, entry: LessonPosition, next: PositionKey) =>
  lesson.positions[next]?.variation ?? entry.variation;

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
 * when at least `FEWEST_RARE` are. Against a person, a move they rarely play is
 * not rare where players at their level often do, which the list compares.
 */
function rareLast(rows: readonly Candidate[]): Candidate[] {
  const isRare = ({ move, share, atLevel }: Candidate, n: number) =>
    n >= ALWAYS_LISTED &&
    share !== undefined &&
    Math.max(share, atLevel?.share ?? 0) < RARE_SHARE &&
    !move.mistake;
  const marked = rows.map((row, n) => (isRare(row, n) ? { ...row, rare: true } : row));
  if (marked.filter(({ rare }) => rare).length < FEWEST_RARE) return [...rows];
  return [...marked.filter(({ rare }) => !rare), ...marked.filter(({ rare }) => rare)];
}

/** `uci` as the guide stores it at `key`, or undefined if it isn't a guide move there. */
export const guideMove = (lesson: Lesson, key: PositionKey, uci: Uci): LessonMove | undefined =>
  lesson.positions[key]?.moves.find((move) => move.uci === uci);

/** The index of the first of `moves` from `pos` that isn't a guide move where it is played, if any. */
export function offGuide(lesson: Lesson, pos: Chess, moves: readonly Uci[]): number | undefined {
  const at = pos.clone();
  for (const [n, uci] of moves.entries()) {
    if (!guideMove(lesson, positionKey(at), uci)) return n;
    playMove(at, uci);
  }
  return undefined;
}

/**
 * `move`'s label where the lesson books it: the guide's book move, or an
 * opportunity's (`found`, or `guided` where an opened opportunity plays it).
 */
export function bookLabel(move: LessonMove | undefined): BookLabel | undefined {
  if (move?.book) return move.found ? 'opportunity' : 'book';
  return move?.guided ? 'opportunity' : undefined;
}

/** Where a line leaves a person's games: they moved there, and never as the line does. */
export interface LineLeft {
  /** How many of their games were in the position. */
  readonly games: number;
}

/** A move of a line, and the position it is played in. */
export interface LineStep {
  readonly from: PositionKey;
  readonly uci: Uci;
}

/**
 * Where a line of `steps` first leaves the games of the person whose counts
 * `lesson` has (`personLesson`), if it does.
 */
export function lineLeft(lesson: Lesson, steps: readonly LineStep[]): LineLeft | undefined {
  for (const { from, uci } of steps) {
    const entry = lesson.positions[from];
    if (!entry?.byPerson) continue;
    const move = guideMove(lesson, from, uci);
    // Their games count alike in every band.
    if (!move || !moveGames(move, 0)) return { games: positionGames(entry, 0)! };
  }
  return undefined;
}

/**
 * Whether the person whose counts `lesson` has (`personLesson`) has games from
 * `key`: there, or on the learner's turn after one of the guide's moves.
 */
export function personPlaysFrom(lesson: Lesson, key: PositionKey): boolean {
  if (keyTurn(key) !== lesson.side) return !!lesson.positions[key]?.byPerson;
  return !!lesson.positions[key]?.moves.some(
    ({ uci }) => lesson.positions[keyPast(key, uci)]?.byPerson,
  );
}

/** The lichess explorer's band (`RATING_BANDS`) for `opponent`, as `opponentBand` picks a lesson's. */
export const explorerBand = (opponent: Opponent) =>
  RATING_BANDS[ratingBandIndex(RATING_BANDS, describeOpponent(opponent).rating)];

/**
 * Which popularity band "most common" reads for `opponent`: the highest band
 * at or below its rating (1500 reads 1400; an engine reads by its estimate).
 * Undefined when the lesson has no counts.
 */
export function opponentBand(lesson: Lesson, opponent: Opponent): number | undefined {
  if (!lesson.popularity) return undefined;
  return ratingBandIndex(lesson.popularity.ratingBands, describeOpponent(opponent).rating);
}

/**
 * Whose estimate stands in where too few of `band`'s games reach a position
 * (`BandShare.estimated`), as the finder's (`estimateSource`). The players whose
 * games are counted elsewhere are `shareSource`'s.
 */
export function estimatedBy(
  { popularity }: Pick<Lesson, 'popularity'>,
  band: number | undefined,
): ReplySource | undefined {
  const lowest = band === undefined ? undefined : popularity?.ratingBands[band];
  return lowest === undefined ? undefined : estimateSource({ from: 'lichess', band: lowest });
}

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
 * 1400–1599" (1500's band), or "rated 1800–1999" for the top band
 * (Patricia's and Stockfish's). Undefined when the lesson has no counts.
 */
export function bandPlayers(lesson: Lesson, opponent: Opponent): string | undefined {
  const band = opponentBand(lesson, opponent);
  if (!lesson.popularity || band === undefined) return undefined;
  return `Lichess players rated ${bandRatings(lesson.popularity.ratingBands[band])}`;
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
 * The variation a line is in at its last position: that of the last position
 * it passed that the guide knows (`guideKnows`). An entry has its own. A
 * line end the file keeps no entry for (`impliedEnds`) has the variations
 * its guide moves are played in: the line keeps the one it was already in
 * where that is one of them or inside one, so a line's last guide move stays
 * in its variation, and a line from elsewhere takes the deepest of them. Example: the Slav's 1.d4
 * d5 2.c4 c6 3.Nc3 Nf6 4.e3 e6 ends lines of the Slav and the Semi-Slav; a
 * line in neither reads the Semi-Slav.
 */
export function lineVariationId(
  lesson: Lesson,
  keys: readonly PositionKey[],
): VariationId | undefined {
  let variation: VariationId | undefined;
  for (const key of keys) {
    if (guideKnows(lesson, key)) variation = knownVariation(lesson, key, variation);
  }
  return variation;
}

/**
 * The variation a list row's move leads into, from a line in `within`: a
 * guide row's `variation`, which every guide row has (`guideMoveVariation`),
 * or for any other row (Stockfish's, an opportunity's), the one
 * `lineVariationId` gives where the guide knows where it leads; undefined
 * where it leaves the guide. Looked up only for the rows a list shows: a
 * move off the guide's entries needs every line end (`impliedEnds`), which a
 * lesson works out in slices once it opens.
 */
export function rowVariation(
  lesson: Lesson,
  within: VariationId | undefined,
  row: Candidate,
): VariationId | undefined {
  if (row.variation !== undefined) return row.variation;
  return guideKnows(lesson, row.next) ? knownVariation(lesson, row.next, within) : undefined;
}

/**
 * The variation of `key`, which the guide knows, on a line in `within`: its
 * entry's, or at a line end the file keeps no entry for, `within` where it
 * is one of the variations the end's guide moves are played in or a
 * variation inside one, else the deepest of those.
 */
function knownVariation(
  lesson: Lesson,
  key: PositionKey,
  within: VariationId | undefined,
): VariationId {
  const entry = lesson.positions[key];
  if (entry) return entry.variation;
  const reached = impliedEnds(lesson).get(key)!;
  const kept =
    within !== undefined && variationPath(lesson, within).some(({ id }) => reached.includes(id));
  return kept ? within : deepest(lesson, reached);
}

/**
 * Of `ids`, the one deepest in the variation tree; of two as deep, the one
 * `variations` lists first.
 */
const deepest = (lesson: Lesson, ids: readonly VariationId[]): VariationId =>
  Object.keys(lesson.variations)
    .filter((id) => ids.includes(id))
    .reduce((best, id) =>
      variationPath(lesson, id).length > variationPath(lesson, best).length ? id : best,
    );

/** `lineVariationId` as a `variationPath`, the opening itself first. */
export function lineVariation(lesson: Lesson, keys: readonly PositionKey[]): VariationOf[] {
  const id = lineVariationId(lesson, keys);
  return id ? variationPath(lesson, id) : [];
}

/** The key of each position in `line` from `start`: index `n` is the position after `n` moves. */
export function lineKeys(line: readonly Uci[], start?: Chess): PositionKey[] {
  return Array.from(playLine(line, start), ({ key }) => key);
}

/**
 * What a learner should look out for, from their own games: the moves they
 * keep playing that cost them, and the openings they score below their level
 * in. Pure functions of the games and of Stockfish's analyses.
 */
import { INACCURACY_LOSS, listedLoss, moveLoss, ROUNDING } from '@/analysis/quality';
import { type Analysis, bestScore, isFinal, sketchOnly } from '@/evaluation/evaluation';
import { sideMood } from '@/game/ending';
import { type Color, colorName, moverAt } from '@/game/replay';
import { cached } from '@/lesson/cache';
import type { Uci } from '@/lesson/lesson';
import { startsWith } from '@/lesson/openings';

import { gamesIn, gamesOf, playedMoves } from './moves';
import type { ProfileGame } from './profile';

/** A move they played in at least `REPEATED` games. */
export interface RepeatedMove {
  /** Names the position (`positionHash`) and the move: the same however a game got there. */
  readonly id: string;
  readonly side: Color;
  /** The moves that led there in their newest game: the same for each move they repeat there, so its position is searched once. */
  readonly line: readonly Uci[];
  /** Every order of moves their games got there by, `line` first: a lesson can have the position by only one of them. */
  readonly orders: readonly (readonly Uci[])[];
  readonly uci: Uci;
  /** `line` with the move. */
  readonly played: readonly Uci[];
  /** In how many of their games they played it. */
  readonly games: number;
  /** How many of their games were in the position. */
  readonly of: number;
}

/** In how many games a move is a habit rather than a slip. */
export const REPEATED = 3;

/** The moves they played in at least `REPEATED` of `games` (newest first), the most played first; found once, since each depth of a search asks. */
export const repeatedMoves = (games: readonly ProfileGame[]) =>
  cached(repeats, games, '', () => findRepeated(games));
const repeats = new WeakMap<readonly ProfileGame[], Map<string, readonly RepeatedMove[]>>();

function findRepeated(games: readonly ProfileGame[]): readonly RepeatedMove[] {
  const played = playedMoves(games);
  const repeated = new Map<string, RepeatedMove>();
  const orders = new Map<string, (readonly Uci[])[]>();
  for (const { side, moves, movedIn } of games) {
    let turn = 0;
    for (const [ply, uci] of moves.entries()) {
      if (moverAt(ply) !== side) continue;
      const position = movedIn[turn++];
      const here = played.get(position) ?? [];
      // Too few games there to repeat a move, as in most positions.
      if (gamesIn(here) < REPEATED) continue;
      const there = orders.get(position) ?? [];
      orders.set(position, there);
      if (!there.some((order) => order.length === ply && startsWith(moves, order)))
        there.push(moves.slice(0, ply));
      const id = `${position} ${uci}`;
      const count = gamesOf(here, uci);
      if (repeated.has(id) || count < REPEATED) continue;
      const [line] = there;
      repeated.set(id, {
        id,
        side,
        line,
        orders: there,
        uci,
        played: [...line, uci],
        games: count,
        of: gamesIn(here),
      });
    }
  }
  return [...repeated.values()].sort((a, b) => b.games - a.games);
}

/** What Stockfish makes of a move: the mover's expected score (0 to 1) before it, how much of that it loses, and the best move. */
export interface Judgement {
  readonly before: number;
  readonly loss: number;
  readonly best: Uci;
}

/** The line whose position must be searched further before a move can be judged. */
interface Unsearched {
  readonly search: readonly Uci[];
}

/**
 * How `move` is judged by `analysisOf` the positions around it, or which to
 * search next. Most repeated moves are fine, so a sketch lets those go; one
 * that looks costly waits for final searches, as every label that stands does.
 */
export function judgeRepeated(
  { line, uci, played, side }: Pick<RepeatedMove, 'line' | 'uci' | 'played' | 'side'>,
  analysisOf: (line: readonly Uci[]) => Analysis | undefined,
): Judgement | Unsearched {
  const before = sketchOnly(analysisOf(line));
  if (!before) return { search: line };
  const listed = listedLoss(before, uci, side);
  const after = listed ? undefined : sketchOnly(analysisOf(played));
  const judged = listed ?? moveLoss(before, after, uci, side);
  if (!judged) return { search: played };
  if (judged.loss >= INACCURACY_LOSS - SKETCH_ERROR) {
    if (!isFinal(before)) return { search: line };
    if (after && !isFinal(after)) return { search: played };
  }
  // Stockfish names no move only where the game is over, and they moved here.
  return {
    before: bestScore(before, side),
    loss: judged.loss,
    best: before.lines[0].uci ?? uci,
  };
}

/** How much less a sketch may find a move costs than the whole search does. */
const SKETCH_ERROR = 0.02;

/** A repeated move that costs them. */
export interface CostlyMove extends RepeatedMove, Judgement {}

/** Those of `moves` `judgementOf` finds an inaccuracy or worse, in the same order. */
export const costlyMoves = (
  moves: readonly RepeatedMove[],
  judgementOf: (move: RepeatedMove) => Judgement | undefined,
): readonly CostlyMove[] =>
  moves.flatMap((move) => {
    const judged = judgementOf(move);
    return judged && judged.loss >= INACCURACY_LOSS ? [{ ...move, ...judged }] : [];
  });

/** `moves`, what each cost over all their games first. */
export const costliestFirst = <Move extends CostlyMove>(moves: readonly Move[]) =>
  [...moves].sort((a, b) => b.games * b.loss - a.games * a.loss);

/** How they score in an opening, and how two players of those ratings would. */
export interface OpeningScore {
  readonly name: string;
  readonly side: Color;
  readonly games: number;
  /** Their score a game (0 to 1). */
  readonly score: number;
  /** What the ratings predict. */
  readonly expected: number;
  /** How far such a score strays from that by luck alone (the standard deviation, were no game drawn). */
  readonly strays: number;
}

/** How many games in an opening say something of how they score there. */
export const OPENING_GAMES = 10;

/** How they score in each opening they played `OPENING_GAMES` or more games in whose players both had a rating. */
export function openingScores(games: readonly ProfileGame[]): readonly OpeningScore[] {
  const openings = new Map<string, { name: string; side: Color; scores: Scored[] }>();
  for (const game of games) {
    const { side } = game;
    const name = game.opening && openingFamily(game.opening);
    const scored = scoredGame(game);
    if (!name || !scored) continue;
    const key = `${side} ${name}`;
    const opening = openings.get(key) ?? { name, side, scores: [] };
    openings.set(key, opening);
    opening.scores.push(scored);
  }
  return Array.from(openings.values(), ({ name, side, scores }) => ({
    name,
    side,
    games: scores.length,
    score: mean(scores.map(({ score }) => score)),
    expected: mean(scores.map(({ expected }) => expected)),
    // Game by game: against a much stronger or weaker player luck does less than against an equal.
    strays: Math.sqrt(sum(scores.map(({ expected }) => expected * (1 - expected)))) / scores.length,
  })).filter((opening) => opening.games >= OPENING_GAMES);
}

/** How far below the ratings' prediction a score has to be. */
const BELOW = 0.05;
/** And how many times further than a player at their level strays by luck alone, who then shows about once in 15 openings. */
const LUCK = 1.5;

/** The openings of `scores` they score below their level in (a gap of just `BELOW` counts, however it rounds), what each cost over all their games first. */
export const weakOpenings = (scores: readonly OpeningScore[]) =>
  scores
    .filter((opening) => belowBy(opening) >= Math.max(BELOW, LUCK * opening.strays) - ROUNDING)
    .sort((a, b) => b.games * belowBy(b) - a.games * belowBy(a));

const belowBy = ({ score, expected }: OpeningScore) => expected - score;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: readonly number[]) => sum(values) / values.length;

type Scored = Pick<OpeningScore, 'score' | 'expected'>;

const SCORES = { won: 1, drawn: 0.5, lost: 0 } as const;

/** One game's score and what its ratings predict; undefined without a result or a rating. */
function scoredGame({ side, result, rating, against }: ProfileGame): Scored | undefined {
  if (!result || !rating || !against) return undefined;
  // Elo's curve, which both sites' ratings follow closely.
  const expected = 1 / (1 + 10 ** ((against - rating) / 400));
  return { score: SCORES[sideMood(result, side)], expected };
}

/**
 * The opening a site's `name` belongs to: "Italian Game" of lichess's
 * "Italian Game: Two Knights Defense", and "Caro Kann Defense" of chess.com's
 * "Caro Kann Defense Advance Variation", which marks no end to it.
 */
export function openingFamily(name: string): string {
  const [family] = name.split(/[:,]/);
  return (
    family.match(
      /^.+? (?:Defen[cs]e|Opening|Game|Gambit|System|Attack)(?: (?:Accepted|Declined))?\b/,
    )?.[0] ?? family
  );
}

/**
 * An opening as the learner meets it: "Against the Scandinavian" for a
 * defence they play White in, else its name and their side, "Queen's Pawn
 * Game, as Black".
 */
export function openingAs({ name, side }: Pick<OpeningScore, 'name' | 'side'>): string {
  const defence = /^(.+) Defen[cs]e$/.exec(name)?.[1];
  return defence && side === 'white' ? `Against the ${defence}` : `${name}, as ${colorName(side)}`;
}

/**
 * The traps opponents could set for the learner: those of the lessons that
 * teach the other side, weighed by the learner's own games as the traps set
 * for an opponent are by theirs (`personLesson`). Pure functions of the
 * lessons and the games.
 */
import { type Color, moverAt, opposite } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { type LessonIndex, startsWith } from '@/lesson/openings';
import { rankOpportunities } from '@/lesson/opportunities';
import { lineKeys, opponentBand } from '@/lesson/select';
import type { Opponent } from '@/opponent/opponent';
import type { Steps } from '@/slices';

import { personLessonSteps } from './lesson';
import { gamesIn, gamesOf, playedAt } from './moves';
import type { ProfileGame } from './profile';

/** A trap opponents could set for the learner. */
export interface OwnTrap {
  /** Its name in the lesson that teaches it. */
  readonly name: string | undefined;
  /** The learner's side. */
  readonly side: Color;
  /** The moves to the position the trap is set in, the learner to move. */
  readonly line: readonly Uci[];
  /** The mistake they are likeliest to make there. */
  readonly mistake: Uci;
  /** How often their moves lead there while the opponent plays for it. */
  readonly reach: number;
  /** How often they then fall for it. */
  readonly trapped: number;
  /** In how many of their games they were there, and in how many they made one of its mistakes. */
  readonly met: number;
  readonly fell: number;
  /** What it costs them a game, in expected score, against an opponent who plays for it. */
  readonly cost: number;
  /** How many of `line`'s first moves count their own games; from there on, which none of them get to, players at their level are counted. */
  readonly knownPlies: number;
  /** The first of their moves on `line` they played only once, by its place in `line`: they may not repeat it. */
  readonly oncePly: number | undefined;
}

/** How often an opponent must be able to get a lesson's opening for its traps to count. */
const MET_OFTEN = 0.2;

/** The least a trap costs a game to be worth looking out for. */
const LEAST_COST = 0.004;

/** The lessons whose opening an opponent can get against them, by their `games`. */
export function lessonsAgainst<Id extends string>(
  index: LessonIndex<Id>,
  games: readonly ProfileGame[],
): readonly Id[] {
  return (Object.keys(index) as Id[]).filter((id) => {
    const { side, lines } = index[id];
    return lines.some(({ moves }) => chanceOf(games, opposite(side), moves) >= MET_OFTEN);
  });
}

/** How often they play their own moves of `line` as `side`, by `games`; 0 where they were never asked. */
const chanceOf = (games: readonly ProfileGame[], side: Color, line: readonly Uci[]) =>
  playedAlong(games, side, line).reduce((chance, played) => chance * shareOf(played), 1);

/** Each of `side`'s moves of `line`: its place there, how many of `games` played it, and how many moved there. */
function playedAlong(games: readonly ProfileGame[], side: Color, line: readonly Uci[]) {
  const keys = lineKeys(line);
  return line.flatMap((uci, ply) => {
    if (moverAt(ply) !== side) return [];
    const here = playedAt(games, keys[ply]);
    return [{ ply, games: gamesOf(here, uci), of: gamesIn(here) }];
  });
}

const shareOf = ({ games, of }: { readonly games: number; readonly of: number }) =>
  of ? games / of : 0;

/** The traps of `lesson` that cost them, by their `games`; where they have none, players at `level` count. */
export function* ownTraps(
  lesson: Lesson,
  games: readonly ProfileGame[],
  level: Opponent,
): Steps<readonly OwnTrap[]> {
  const side = opposite(lesson.side);
  const played = yield* personLessonSteps(lesson, games);
  const { setups } = yield* rankOpportunities(played, opponentBand(lesson, level), []);
  return setups.flatMap(({ key, line, cues, reach, trapped, score }): OwnTrap[] => {
    if (!score || !reach || !trapped || score < LEAST_COST) return [];
    const here = playedAt(games, key);
    const own = playedAlong(games, side, line);
    return [
      {
        name: lesson.positions[key].setup?.name,
        side,
        line,
        // The likeliest comes first.
        mistake: cues[0].move.uci,
        reach,
        trapped,
        met: gamesIn(here),
        fell: cues.reduce((sum, { move }) => sum + gamesOf(here, move.uci), 0),
        cost: score,
        knownPlies: own.find((move) => !move.of)?.ply ?? line.length,
        oncePly: own.find((move) => move.games === 1)?.ply,
      },
    ];
  });
}

/** How many traps the page names. */
const MOST_TRAPS = 6;

/**
 * The costliest of `traps`, from every lesson: one for each way in, since a
 * trap further down another's line is met only by getting past that one.
 */
export function worstTraps(traps: readonly OwnTrap[]): readonly OwnTrap[] {
  const worst: OwnTrap[] = [];
  for (const trap of [...traps].sort((a, b) => b.cost - a.cost)) {
    if (worst.length === MOST_TRAPS) break;
    const sameWay = worst.some(
      ({ line }) => startsWith(trap.line, line) || startsWith(line, trap.line),
    );
    if (!sameWay) worst.push(trap);
  }
  return worst;
}

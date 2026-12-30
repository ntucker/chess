/**
 * The traps opponents could set for the learner: those of the lessons that
 * teach the other side, weighed by the learner's own games as the traps set
 * for an opponent are by theirs (`personLesson`). Pure functions of the
 * lessons and the games.
 */
import { ROUNDING } from '@/analysis/quality';
import { type Color, moverAt, opposite } from '@/game/replay';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { type LessonIndex, startsWith } from '@/lesson/openings';
import { rankOpportunities } from '@/lesson/opportunities';
import { trappedOnce } from '@/lesson/opportunityGuide';
import { lineKeys, opponentBand } from '@/lesson/select';
import { moveShare, personCount, playedOnce } from '@/lesson/share';
import type { Opponent } from '@/opponent/opponent';
import type { Steps } from '@/slices';

import { personLessonSteps } from './lesson';
import { gamesIn, gamesOf, playedAt } from './moves';
import type { ProfileGame } from './profile';

/** A trap opponents could set for the learner. */
export interface OwnTrap {
  /** The position it is set in, the learner to move. */
  readonly key: PositionKey;
  /** Its name in the lesson that teaches it. */
  readonly name: string | undefined;
  /** The learner's side. */
  readonly side: Color;
  /** The fewest moves there that games play; where none do, those their games take most often. */
  readonly line: readonly Uci[];
  /** The mistake they are likeliest to make there. */
  readonly mistake: Uci;
  /** How often their moves lead there while the opponent plays for it. */
  readonly reach: number;
  /** How often `mistake` is then played: by them where they were there, else by the players of `band`. */
  readonly share: number;
  /** `share` is Maia's estimate, too few players of `band` having been there. */
  readonly estimated: boolean;
  /** Who counts where they have no games: lichess players of the band from this rating (`bandRatings`), as `opponentBand` picks it for their level. */
  readonly band: number;
  /** In how many of their games they were there, and in how many they played `mistake`. */
  readonly met: number;
  readonly played: number;
  /** What it costs them a game, in expected score, against an opponent who plays for it. */
  readonly cost: number;
  /** The first of their moves on `line`, by its place there, that none of their games got to choose. */
  readonly unmetPly: number | undefined;
  /** They played `mistake`, or a move that all of its reach or its traps rest on, in only one game, and may not repeat it. */
  readonly once: boolean;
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
    return lines.some(
      ({ moves }) => chanceOf(games, opposite(side), moves) >= MET_OFTEN - ROUNDING,
    );
  });
}

/** How often they play their own moves of `line` as `side`, by `games`; 0 where they were never asked. */
const chanceOf = (games: readonly ProfileGame[], side: Color, line: readonly Uci[]) =>
  playedAlong(games, side, line).reduce(
    // Never asked, they are not known to play it.
    (chance, { games: played, of }) => chance * (moveShare(played, of) ?? 0),
    1,
  );

/** Each of `side`'s moves of `line`: its place there, how many of `games` played it, and how many moved there. */
function playedAlong(games: readonly ProfileGame[], side: Color, line: readonly Uci[]) {
  const keys = lineKeys(line);
  return line.flatMap((uci, ply) => {
    if (moverAt(ply) !== side) return [];
    const here = playedAt(games, keys[ply]);
    return [{ ply, games: gamesOf(here, uci), of: gamesIn(here) }];
  });
}

/** The traps of `lesson` that cost them, by their `games`; where they have none, players about as strong as `level` count. */
export function* ownTraps(
  lesson: Lesson,
  games: readonly ProfileGame[],
  level: Opponent,
): Steps<readonly OwnTrap[]> {
  const side = opposite(lesson.side);
  const band = opponentBand(lesson, level);
  // Without counts no trap has a chance to compare.
  if (!lesson.popularity || band === undefined) return [];
  const { ratingBands } = lesson.popularity;
  const theirs = yield* personLessonSteps(lesson, games);
  const { setups } = yield* rankOpportunities(theirs, band, []);
  return setups.flatMap(({ key, line, cues, reach, reachOnce, score }): OwnTrap[] => {
    // The likeliest comes first. None is played where they were there and never fell for it.
    const [cue] = cues;
    const { move, share, estimated } = cue;
    if (!score || !reach || !share || score < LEAST_COST) return [];
    const { games: played, of: met } = personCount(cue) ?? { games: 0, of: 0 };
    return [
      {
        key,
        name: lesson.positions[key].setup?.name,
        side,
        line,
        mistake: move.uci,
        reach,
        share,
        estimated: !!estimated,
        band: ratingBands[band],
        met,
        played,
        cost: score,
        unmetPly: playedAlong(games, side, line).find(({ of }) => !of)?.ply,
        once: playedOnce(cue) || !!reachOnce || trappedOnce(theirs, key, band),
      },
    ];
  });
}

/** How many traps the page names. */
const MOST_TRAPS = 6;

/**
 * The costliest of `traps`, from every lesson: one for each position, which
 * two lessons can teach, and one for each way in, since a trap further down
 * another's line is met only by getting past that one.
 */
export function worstTraps(traps: readonly OwnTrap[]): readonly OwnTrap[] {
  const worst: OwnTrap[] = [];
  for (const trap of [...traps].sort((a, b) => b.cost - a.cost)) {
    if (worst.length === MOST_TRAPS) break;
    const sameWay = worst.some(
      ({ key, side, line }) =>
        key === trap.key ||
        (side === trap.side && (startsWith(trap.line, line) || startsWith(line, trap.line))),
    );
    if (!sameWay) worst.push(trap);
  }
  return worst;
}

/**
 * Writes opportunities into a lesson's guide tree (docs/plans/opportunities.md,
 * pieces D1 and L), so a lesson plays them back as it plays a marked trap
 * (`lineCue` in src/lesson/cue.ts): the importer writes the finds it
 * keeps into the shipped files, and the app writes the learner's saved set-ups
 * into the lesson it shows (src/opportunity/saved.ts).
 */
import type { Chess } from 'chessops/chess';

import { parsePosition, playMove, positionKey } from '@/game/replay';
import { walkTo } from '@/opportunity/walk';

import type {
  GuidePages,
  Lesson,
  LessonMove,
  LessonPosition,
  Mistake,
  PositionKey,
  SetupMeasure,
  SetupNode,
  Uci,
} from './lesson';
import { keepMistakeLines } from './mistakes';
import { entryWithMoves } from './select';
import { endAtSetups } from './setupTree';

/** What a mark measures (`Mistake.cost` and `Mistake.gain`). */
export interface MarkScores {
  /** What the mistake gives away (`Mistake.cost`). */
  readonly cost: number;
  /** What knowing it is worth in each of the lesson's rating bands (`Mistake.gain`), where measured. */
  readonly gain?: readonly number[];
}

/** An opportunity as a lesson's tree keeps it: its moves, and what the mark records. */
export interface FindFragment extends MarkScores {
  /** Act I: the moves from the lesson's start to the position where the opponent errs. */
  readonly line: readonly Uci[];
  /** The opponent's mistake, which gets the mark. */
  readonly mistake: Uci;
  /** The replies that punish it, best first: the first starts the mark's line. */
  readonly replies: readonly Uci[];
  /** Act III: the moves after the best reply. */
  readonly payoff: readonly Uci[];
}

type Entry = Omit<LessonPosition, 'moves'> & { moves: LessonMove[] };

/** An expected score or share as the lesson file keeps it: to a thousandth, finer than any screen shows. */
export const thousandths = (score: number) => Math.round(score * 1000) / 1000;

/** `mistake` with `scores` as the lesson file keeps them, replacing any it had. */
const scored = (mistake: Mistake, { cost, gain }: MarkScores): Mistake => ({
  ...mistake,
  cost: thousandths(cost),
  ...(gain && { gain: gain.map(thousandths) }),
});

/** A marked move of a lesson, measured (`measureMarks` in scripts/import-study/finds.ts). */
export interface MarkMeasure extends MarkScores {
  /** The position the mistake is played in. */
  readonly key: PositionKey;
  readonly uci: Uci;
}

/** `lesson` with each of `measures` on its mark (`scored`). */
export function withMeasures(lesson: Lesson, measures: readonly MarkMeasure[]): Lesson {
  const positions = { ...lesson.positions };
  for (const { key, uci, ...scores } of measures) {
    const entry = positions[key];
    positions[key] = {
      ...entry,
      moves: entry.moves.map((move) =>
        move.uci === uci ? { ...move, mistake: scored(move.mistake!, scores) } : move,
      ),
    };
  }
  return { ...lesson, positions };
}

/** Puts `uci` among `entry`'s moves as `edit` makes it, from the guide's move or else a new one. */
function upsert(entry: Entry, uci: Uci, edit: (move: LessonMove) => LessonMove = (move) => move) {
  const i = entry.moves.findIndex((move) => move.uci === uci);
  entry.moves[i < 0 ? entry.moves.length : i] = edit(entry.moves[i] ?? { uci });
}

/** `move` as a book move: the guide's stays as it is, and one the finder books is `found`. */
const booked = (move: LessonMove): LessonMove =>
  move.book ? move : { ...move, book: true, found: true };

/**
 * Whether `lesson`, as given, has no moves at `pos` (`entryWithMoves`): its
 * line ended before it, or never came. Read from the lesson given rather than
 * the tree being written, so every find in one call that passes such a
 * position books its learner move there, whatever the finds' order.
 */
const pastEnd = (lesson: GuidePages, pos: Chess) => !entryWithMoves(lesson, positionKey(pos));

/**
 * Whether `find` plays from `start`: every move legal, and each other reply
 * legal at the cue. `writeFinds` doesn't check this; its callers pass only
 * finds that play.
 */
export function findPlays(
  start: Chess,
  find: Pick<FindFragment, 'line' | 'mistake' | 'replies' | 'payoff'>,
): boolean {
  const pos = start.clone();
  if (!find.line.every((uci) => playMove(pos, uci))) return false;
  if (!playMove(pos, find.mistake)) return false;
  const cue = pos.clone();
  if (!find.replies.slice(1).every((uci) => playMove(cue.clone(), uci))) return false;
  return [find.replies[0], ...find.payoff].every((uci) => uci !== undefined && playMove(pos, uci));
}

/**
 * `lesson` with each of `finds` in its tree. Each find must play from the
 * lesson's start (`findPlays`; not checked here), with the mistake by the
 * side the learner doesn't play.
 *
 * Along Act I it adds the moves the guide lacks: the learner's as ordinary
 * moves where the guide has others there (so the repertoire stays the
 * guide's), and as book moves where the lesson given has none (past a line's
 * end, so a clean Practice run plays on to the cue). It marks the mistake
 * with its cost and any gain; it books every reply the cue accepts and the
 * learner's Act III moves, and adds the opponent's Act III moves where the
 * guide has none. Each move it books that the guide didn't is `found`, so
 * it is labelled as the opportunity's rather than the guide's. New
 * positions take the variation of the one before. Each new marker's line is
 * stored only where the guide's choice rule doesn't give it, and every older
 * marker keeps the line it had. A mistake the guide already marks (a trap
 * migrated from a study) keeps its line and verdict and only gains its cost
 * and gain.
 *
 * Finds in one call are each judged against the lesson given. A later call,
 * on the lesson an earlier one wrote, leaves a learner move unbooked where
 * that earlier find booked another.
 *
 * `lesson` may be its part of the shared file (./shared.ts), which holds only the positions other
 * guides have too and those around them: a learner's move from any other counts as past the line's
 * end.
 */
export function writeFinds<L extends GuidePages & Pick<Lesson, 'start'>>(
  lesson: L,
  finds: readonly FindFragment[],
): L {
  if (!finds.length) return lesson;
  const start = parsePosition(lesson.start)!;
  const positions: Record<PositionKey, Entry> = {};
  for (const [key, entry] of Object.entries(lesson.positions))
    positions[key] = { ...entry, moves: [...entry.moves] };
  for (const find of finds) {
    const pos = start.clone();
    let variation = positions[positionKey(pos)].variation;
    /** The entry for `pos`, made in the variation of the position before where the guide has none. */
    const here = () => {
      const entry = (positions[positionKey(pos)] ??= { variation, moves: [] });
      variation = entry.variation;
      return entry;
    };
    const play = (uci: Uci, edit?: (move: LessonMove) => LessonMove) => {
      upsert(here(), uci, edit);
      playMove(pos, uci);
    };
    for (const uci of find.line)
      play(uci, pos.turn === lesson.side && pastEnd(lesson, pos) ? booked : undefined);
    const marked = here().moves.find((move) => move.uci === find.mistake)?.mistake;
    play(find.mistake, (move) => ({
      ...move,
      mistake: scored(marked ?? { line: [find.replies[0], ...find.payoff] }, find),
    }));
    if (marked) continue;
    const cue = here();
    for (const uci of [find.replies[0], ...find.payoff])
      play(uci, pos.turn === lesson.side ? booked : undefined);
    // After the best reply, so the guide's choice rule plays it first where no counts say otherwise.
    for (const uci of find.replies.slice(1)) upsert(cue, uci, booked);
  }
  // The new markers store their whole line, so this keeps each as written; the
  // older ones keep the guide's line they had before.
  return keepMistakeLines(lesson, { ...lesson, positions });
}

/** A set-up as a lesson keeps it (`LessonPosition.setup`), with the mistakes that make it one. */
export interface SetupFragment {
  /** The moves from the lesson's start to the set-up, the last the learner's entering move. */
  readonly line: readonly Uci[];
  /** How its lines end in each of the lesson's rating bands, and the lines themselves. */
  readonly measure: SetupMeasure;
  /** The replies there that are mistakes in some band, each with its cost and a move that punishes it. */
  readonly mistakes: readonly { readonly uci: Uci; readonly cost: number; readonly reply: Uci }[];
}

/**
 * `lesson` with each of `setups` on its position and White's best-play
 * scores (`LessonPosition.bestPlay`) at the positions of its tree that
 * `bestPlay` names, which must hold each set-up's and the one before its
 * entering move. Each mistake is written as a find whose line ends at its
 * reply (`writeFinds`), so it plays back as a cue; its lines, the
 * opportunity guide's tree, stay on the set-up (`SetupMeasure.lines`), each
 * ending where it reaches another set-up's (`endAtSetups`).
 * Values are kept to a thousandth, and a band whose won share rounds to 0
 * keeps a score of 0.
 */
export function writeSetups(
  lesson: Lesson,
  setups: readonly SetupFragment[],
  bestPlay: Readonly<Record<PositionKey, number>>,
): Lesson {
  const written = writeFinds(
    lesson,
    setups.flatMap(({ line, mistakes }) =>
      mistakes.map(({ uci, cost, reply }) => ({
        line,
        mistake: uci,
        replies: [reply],
        payoff: [],
        cost,
      })),
    ),
  );
  const positions = { ...withBestPlay(written, bestPlay).positions };
  const placed = setups.map(({ line, measure }) => ({
    key: walkTo(lesson.start, line)!.key,
    measure,
  }));
  for (const { key, measure } of placed) {
    const won = measure.won.map(thousandths);
    positions[key] = {
      ...positions[key],
      setup: {
        won,
        score: measure.score.map((score, band) => (won[band] ? thousandths(score) : 0)),
        cost: measure.cost.map(thousandths),
        ...(measure.lines && { lines: rounded(measure.lines) }),
      },
    };
  }
  // One position stores one tree: each set-up's lines end where they reach another's.
  const uncut: Lesson = { ...written, positions };
  const cut = { ...positions };
  for (const { key } of placed) {
    const lines = endAtSetups(uncut, key);
    if (lines) cut[key] = { ...cut[key], setup: { ...cut[key].setup!, lines } };
  }
  return { ...written, positions: cut };
}

/** `lesson` with White's best-play scores (`LessonPosition.bestPlay`) on the positions `bestPlay` names that it holds, to a thousandth. */
export function withBestPlay(
  lesson: Lesson,
  bestPlay: Readonly<Record<PositionKey, number>>,
): Lesson {
  const positions = { ...lesson.positions };
  for (const [key, score] of Object.entries(bestPlay))
    if (positions[key]) positions[key] = { ...positions[key], bestPlay: thousandths(score) };
  return { ...lesson, positions };
}

/** `node` with its costs and best-play score to a thousandth. */
const rounded = ({ moves, bestPlay, ...node }: SetupNode): SetupNode => ({
  ...node,
  ...(bestPlay !== undefined && { bestPlay: thousandths(bestPlay) }),
  moves: moves.map(({ cost, then, ...move }) => ({
    ...move,
    ...(cost !== undefined && { cost: thousandths(cost) }),
    ...(then && { then: rounded(then) }),
  })),
});

/**
 * Checks a lesson against an engine before it is written, so that a lesson
 * merged from several guides never recommends a bad move or shows a verdict
 * the engine contradicts:
 *
 * - A learner's book move the engine calls a mistake or a blunder (the app's
 *   own move labels, analysis/quality.ts) stops being a book move, and so does
 *   every book move only reachable through it. An inaccuracy stays: opening
 *   theory is full of them, and the app labels it for the learner anyway.
 *   In a gambit lesson (`gambit`) a mistake stays too while the learner's
 *   expected score after it is still `GAMBIT_FLOOR` or more, and gets a note
 *   saying what Stockfish thinks of it: the Stafford's 3...Nc6 gives away
 *   0.12 for its traps. In any lesson, so does a trappy side move: one
 *   beside a book move the engine keeps (a guide's recommendation, the safe
 *   route), whose line leads to a trap the lesson marks that the kept move's
 *   doesn't (`bookReach`): the Italian's 14.Bb5+, beside 14.Qe2, gives away
 *   0.13 for the 14...c6 trap. The floor is the board's, not the move's, so a
 *   line of such mistakes can't slide toward a lost position.
 * - A note goes when its verdict is two or more steps from the engine's on
 *   the scale = ⩲ ± +- (an evaluation badge, or where a line ends), unless
 *   it only understates the same side's edge.
 * - A mistake's mark (`LessonMove.mistake`) goes when its move is no error
 *   at all, or when its verdict is that far from the engine's where its line
 *   ends (`mistakeLine`, the line the app shows); so does every note that
 *   names it. Where the engine still calls the move a mistake or blunder and
 *   the punishing side is ahead there, the mark stays with the engine's verdict.
 *
 * Given a deeper search (`deeper`, the app's own), it judges the marks and
 * the positions on their lines, since the app shows the learner its verdict
 * there and a quick search can miss the punishment: 14...c6 in the Italian's
 * Møller Attack loses to 15.Nxf7, which the quick search doesn't see.
 *
 * Each change is reported, so a person can read what the engine overruled.
 *
 * `fillBook`, run before it on every lesson, picks a book move wherever the
 * guide shows the learner moves but recommends none.
 */
import { Chess } from 'chessops/chess';
import type { Color } from 'chessops/types';

import {
  evaluationReading,
  scoreFor,
  type Evaluation,
  type FinalAnalysis,
} from '@/evaluation/evaluation';
import { isMistake, judgeMove, judgement } from '@/analysis/quality';
import {
  lineSans,
  numberedLine,
  parsePosition,
  parsePositionKey,
  playMove,
  positionKey,
} from '@/game/replay';
import { lineKeys } from '@/lesson/select';
import { needsBookMove } from '@/lesson/cleanRun';
import { markId, mistakeLine } from '@/lesson/mistakes';
import { markedMistakes } from '@/lesson/opportunities';
import { GAMBIT_FLOOR } from '@/opportunity/limits';
import type {
  Evaluation as Verdict,
  Lesson,
  LessonMove,
  LessonPosition,
  Note,
  PositionKey,
  Uci,
} from '@/lesson/lesson';

import { direction, plyOf, textVerdicts } from './text';

/**
 * The engine's final analysis of the position after `line` from the lesson's
 * start, reached at `key`: its best move, when it names one, and how the
 * position stands after it.
 */
export type Evaluate = (line: readonly Uci[], key: PositionKey) => Promise<FinalAnalysis>;

/** A line cut where the engine overruled its book move, with the positions it dropped. */
type CutLine = { line: string; moves: readonly string[]; positions: number };

/**
 * A mark (`markId`) whose verdict the engine corrected: the moves from the
 * lesson's start through the marked move, the guide's verdict and the
 * engine's, and the notes naming it that went for repeating the guide's side
 * and not the engine's.
 */
export interface CorrectedVerdict {
  readonly mark: string;
  readonly moves: readonly Uci[];
  readonly said: Verdict;
  readonly engine: Verdict;
  readonly droppedNotes: readonly string[];
}

export interface EngineReport {
  /** Mistakes kept as book moves (a gambit lesson's, a guide's sharp choice), with how the engine scores the position after. */
  readonly gambits: readonly { line: string; move: string; evaluation: string }[];
  /** Book moves the engine overruled, with the line before each, in SAN. */
  readonly unbooked: readonly { line: string; move: string; quality: string }[];
  /** Book moves left that no book path reaches any more. */
  readonly unreachable: readonly { line: string; move: string }[];
  /**
   * Each position where the line now ends, since the engine overruled every
   * move the guide recommended there: its moves, and how many positions went.
   */
  readonly cut: readonly CutLine[];
  /** Notes dropped, where they were and why. */
  readonly dropped: readonly { line: string; text: string; reason: string }[];
  /** The marks it overruled (`markId`), and why. */
  readonly marks: readonly { mark: string; reason: string }[];
  /** The marks whose verdict the engine corrected: what the guide said, and the engine's. */
  readonly verdicts: readonly CorrectedVerdict[];
  /** What `fillBook` picked, or ended, again where the engine overruled one of several guide moves. */
  readonly refilled: FillReport;
}

/** `lesson` with what `evaluate` overrules taken out, and what was taken. */
export async function engineCheck(
  marked: Lesson,
  evaluate: Evaluate,
  {
    gambit = false,
    deeper,
  }: {
    readonly gambit?: boolean;
    /** A deeper search, which judges the marks and the positions on their lines. */
    readonly deeper?: Evaluate;
  } = {},
): Promise<{ lesson: Lesson; report: EngineReport }> {
  const lines = linesTo(marked);
  const evaluation = cachedEvaluation(evaluate);
  const deepEvaluation = deeper ? cachedEvaluation(deeper) : evaluation;
  const report = {
    unbooked: [] as { line: string; move: string; quality: string }[],
    gambits: [] as { line: string; move: string; evaluation: string }[],
    unreachable: [] as { line: string; move: string }[],
    cut: [] as CutLine[],
    dropped: [] as { line: string; text: string; reason: string }[],
  };

  const { overruled: overruledMarks, verdicts } = await judgeMarks(
    marked,
    lines,
    deepEvaluation,
    report.dropped,
  );
  // A note naming a corrected mark goes where its words repeat the guide's
  // side and not the engine's: it states the verdict the engine overruled.
  const { lesson, dropped } = withoutMarks(
    withVerdicts(marked, verdicts),
    new Set(overruledMarks.keys()),
    (mark, note) => {
      const corrected = verdicts.get(mark);
      return !corrected || !repeatsGuide(note.text, corrected, marked.side);
    },
  );
  for (const { at, text, marks: goesFor } of dropped) {
    const line = sans(lesson, lines.get(at)?.line ?? []);
    const reasons = [
      ...(goesFor.some((mark) => overruledMarks.has(mark))
        ? ['names a mistake whose mark went']
        : []),
      ...goesFor.flatMap((mark) => {
        const corrected = verdicts.get(mark);
        return corrected
          ? [`repeats the guide's ${corrected.said}, engine ${corrected.engine}`]
          : [];
      }),
    ];
    report.dropped.push({ line, text, reason: reasons.join('; ') });
  }
  const corrections = [...verdicts.values()].map((corrected) => ({
    ...corrected,
    droppedNotes: dropped
      .filter(({ marks: goesFor }) => goesFor.includes(corrected.mark))
      .map(({ text }) => text),
  }));
  const marks = markedMistakes(lesson);
  const traps = new Set(marks.map(({ key }) => key));
  const onTrapLines = new Set(
    marks.flatMap(({ key, move }) => {
      const pos = parsePositionKey(key);
      return pos ? lineKeys(mistakeLine(lesson, key, move), pos) : [];
    }),
  );
  // One depth per position: a move is judged by its origin's search (before
  // and after alike), a note by the search of the position it describes.
  const searchAt = (key: PositionKey) => (onTrapLines.has(key) ? deepEvaluation : evaluation);

  // The engine's judgement of each learner's book move, by position.
  const judged = new Map<PositionKey, Judged>();
  for (const [key, position] of Object.entries(lesson.positions)) {
    const at = lines.get(key);
    const bookMoves = position.moves.filter(({ book }) => book);
    if (!at || at.pos.turn !== lesson.side || bookMoves.length === 0) continue;
    const search = searchAt(key);
    const before = await search(at.line, at.pos);
    const judgements = new Map<Uci, Judgement>();
    for (const { uci } of bookMoves) {
      const after = await search([...at.line, uci], played(at.pos, uci));
      judgements.set(uci, judgement(before, after, uci, lesson.side));
    }
    judged.set(key, { pos: at.pos, judgements });
  }

  const decided = decideBookMoves(lesson, judged, traps, gambit);
  const positions: Record<PositionKey, LessonPosition> = {};
  /** Where the engine overruled a book move. */
  const overruledAt = new Set<PositionKey>();
  const keepNote = (pos: Chess, line: readonly Uci[]) => async (note: Note) => {
    const reason = await overruled(note, pos, line, searchAt(positionKey(pos)));
    if (reason) report.dropped.push({ line: sans(lesson, line), text: note.text, reason });
    return !reason;
  };
  for (const [key, position] of Object.entries(lesson.positions)) {
    const at = lines.get(key);
    if (!at) {
      positions[key] = position;
      continue;
    }
    const moves: LessonMove[] = [];
    for (const move of decided.positions[key].moves) {
      const after = played(at.pos, move.uci);
      const line = [...at.line, move.uci];
      let gambitNote: Note | undefined;
      const judgedMove = judged.get(key)?.judgements.get(move.uci);
      if (judgedMove && decided.gambits.get(key)?.has(move.uci)) {
        gambitNote = gambitNoteFor(judgedMove.evaluation, lesson.side);
        report.gambits.push({
          line: sans(lesson, at.line),
          move: san(at.pos, move.uci),
          evaluation: describe(judgedMove.evaluation),
        });
      } else if (judgedMove && !move.book) {
        overruledAt.add(key);
        report.unbooked.push({
          line: sans(lesson, at.line),
          move: san(at.pos, move.uci),
          quality: judgedMove.quality,
        });
      }
      const kept = await filter(move.notes ?? [], keepNote(after, line));
      const notes = gambitNote ? [...kept, gambitNote] : kept;
      // The book flag and its mark after the move's other fields, where lessons keep them.
      const { book, found, notes: _notes, ...rest } = move;
      moves.push({
        ...rest,
        ...(book && { book, ...(found && { found }) }),
        ...(notes.length > 0 && { notes }),
      });
    }
    const notes = await filter(position.notes ?? [], keepNote(at.pos, at.line));
    const { notes: _notes, ...rest } = position;
    positions[key] = { ...rest, moves, ...(notes.length > 0 && { notes }) };
  }

  cutLines(lesson, positions, overruledAt, lines, report.cut);
  // Where it overruled one of several guide moves, pick again among them before
  // judging what book moves still reach: the line goes on through the guide's own.
  const refilled = await fillBookWith({ ...lesson, positions }, searchAt);
  const reached = bookReach(refilled.lesson);
  const positionsLeft: Record<PositionKey, LessonPosition> = { ...refilled.lesson.positions };
  for (const [key, position] of Object.entries(positionsLeft)) {
    const at = lines.get(key);
    // A position no line reaches is the checker's to refuse, not this.
    if (reached.has(key) || !at) continue;
    positionsLeft[key] = {
      ...position,
      moves: position.moves.map(({ book, found: _found, ...move }) => {
        if (book)
          report.unreachable.push({ line: sans(lesson, at.line), move: san(at.pos, move.uci) });
        return move;
      }),
    };
  }
  return {
    lesson: { ...refilled.lesson, positions: positionsLeft },
    report: {
      ...report,
      marks: [...overruledMarks].map(([mark, reason]) => ({ mark, reason })),
      verdicts: corrections,
      refilled: refilled.report,
    },
  };
}

type Judgement = ReturnType<typeof judgement>;

/** A learner's position and the engine's judgement of each of its book moves. */
type Judged = { readonly pos: Chess; readonly judgements: ReadonlyMap<Uci, Judgement> };

/**
 * `lesson`'s positions with each book move `judged` an error unbooked, unless
 * it stays (`gambits`) as a gambit (`gambit`) or a trappy side move: a mistake, still
 * playable, beside a kept book move, whose taught lines reach one of `traps`
 * that no kept sibling's lines reach. Each position is decided after every
 * position its moves lead to (`descendantsFirst`), and again until nothing
 * changes, so a move's lines count only the book moves kept past it.
 */
function decideBookMoves(
  lesson: Lesson,
  judged: ReadonlyMap<PositionKey, Judged>,
  traps: ReadonlySet<PositionKey>,
  gambit: boolean,
): {
  positions: Record<PositionKey, LessonPosition>;
  gambits: ReadonlyMap<PositionKey, ReadonlySet<Uci>>;
} {
  const positions = { ...lesson.positions };
  // Shares `positions`, so the moves past a position read as already decided.
  const decided = { ...lesson, positions };
  const order = descendantsFirst(lesson).filter((key) => judged.has(key));
  const isBook = (key: PositionKey, uci: Uci) =>
    positions[key].moves.some((move) => move.uci === uci && move.book);
  // Again until nothing changes: where a line repeats a position, a pass can
  // decide a position before one past it.
  for (let changed = true; changed;) {
    changed = false;
    for (const key of order) {
      const { pos, judgements } = judged.get(key)!;
      const isError = (uci: Uci) => isMistake(judgements.get(uci)?.quality);
      const reached = new Map<Uci, PositionKey[]>();
      const trapsAfter = (uci: Uci) => {
        let found = reached.get(uci);
        if (!found) {
          found = [...bookReach(decided, [played(pos, uci)])].filter((trap) => traps.has(trap));
          reached.set(uci, found);
        }
        return found;
      };
      const isTrappySideMove = (uci: Uci) => {
        const kept = [...judgements.keys()].filter((other) => other !== uci && !isError(other));
        return (
          kept.length > 0 &&
          trapsAfter(uci).some((trap) => kept.every((other) => !trapsAfter(other).includes(trap)))
        );
      };
      const staysBook = (uci: Uci) => {
        const { quality, evaluation } = judgements.get(uci)!;
        return (
          !isError(uci) ||
          (quality === 'mistake' &&
            playable(evaluation, lesson.side) &&
            (gambit || isTrappySideMove(uci)))
        );
      };
      const unbooked = new Set(
        [...judgements.keys()].filter((uci) => isBook(key, uci) && !staysBook(uci)),
      );
      if (unbooked.size === 0) continue;
      changed = true;
      positions[key] = {
        ...positions[key],
        moves: positions[key].moves.map((move) => {
          if (!unbooked.has(move.uci)) return move;
          // An opportunity's mark (`found`) goes with the book flag it qualifies.
          const { book: _book, found: _found, ...rest } = move;
          return rest;
        }),
      };
    }
  }
  const gambits = new Map(
    order.map((key) => {
      const { judgements } = judged.get(key)!;
      const kept = [...judgements].filter(
        ([uci, verdict]) => isMistake(verdict?.quality) && isBook(key, uci),
      );
      return [key, new Set(kept.map(([uci]) => uci))];
    }),
  );
  return { positions, gambits };
}

/**
 * `lesson`'s positions, each after every position its moves lead to, but
 * where a line repeats a position: a depth-first walk's postorder.
 */
function descendantsFirst(lesson: Lesson): PositionKey[] {
  const order: PositionKey[] = [];
  const seen = new Set<PositionKey>();
  const visit = (pos: Chess) => {
    const key = positionKey(pos);
    if (seen.has(key)) return;
    seen.add(key);
    for (const { uci } of lesson.positions[key]?.moves ?? []) visit(played(pos, uci));
    order.push(key);
  };
  visit(startOf(lesson));
  return order;
}

/**
 * Ends the line where the engine overruled the guide's only move there:
 * left in, the lesson would still offer the overruled move as its main one.
 * The position goes with its move, like any line's end, and so do the
 * positions only it reached. Where the guide shows other moves, the
 * position stays without a book move for `fillBook` to pick one again
 * (4.d3 in the Giuoco Piano, whose guide books 4...f5 but also shows 4...Nf6).
 */
function cutLines(
  lesson: Lesson,
  positions: Record<PositionKey, LessonPosition>,
  overruledAt: ReadonlySet<PositionKey>,
  lines: ReadonlyMap<PositionKey, { line: Uci[]; pos: Chess }>,
  cut: CutLine[],
) {
  for (const key of overruledAt) {
    const position = positions[key];
    // Gone already when an earlier cut was the only way to it.
    if (!position || position.moves.length > 1 || position.moves.some(({ book }) => book)) continue;
    const at = lines.get(key)!;
    cut.push({
      line: sans(lesson, at.line),
      moves: position.moves.map(({ uci }) => san(at.pos, uci)),
      positions: endLine(lesson, positions, key, lines),
    });
  }
}

/**
 * Deletes the position `key` and the positions only it reached, so the line
 * ends at the move into it; how many positions went.
 */
function endLine(
  lesson: Lesson,
  positions: Record<PositionKey, LessonPosition>,
  key: PositionKey,
  lines: ReadonlyMap<PositionKey, unknown>,
): number {
  const before = Object.keys(positions).length;
  delete positions[key];
  const still = linesTo({ ...lesson, positions });
  for (const other of Object.keys(positions))
    if (lines.has(other) && !still.has(other)) delete positions[other];
  return before - Object.keys(positions).length;
}

/** Why `fillBook` booked a move no guide shows. */
export const ENGINES_OWN = "Stockfish's best: the engine overruled every guide move";

export interface FillReport {
  /** Book moves picked where the guide recommended none, with the line before each and why. */
  readonly filled: readonly { line: string; move: string; why: string }[];
  /** Positions where the line now ends, since the engine overruled every move the guide shows and named none. */
  readonly ended: readonly CutLine[];
}

/**
 * A note that names its own move the main line: "This is the main line".
 * One that only starts with "The main line" may go on to name another move
 * ("The main line is 3.Nc3"), so it doesn't count.
 */
const MAIN = /\bthis is the main (?:line|move|reply|continuation)\b/i;

/**
 * `lesson` with a book move wherever a learner playing only book moves meets
 * the guide's moves but no recommended one: a guide's alternative it
 * analyses where another chapter transposes, or a trap's punishing reply only
 * comment text gives. The pick is the guide's only move there, or the one its
 * note calls the main line, else Stockfish's best of the guide's moves; never
 * one the engine calls a mistake or a blunder. Where every move is one,
 * Stockfish's own best move becomes the book move, so the guide's moves stay
 * as warnings ("Bf5 is a blunder here"); the line ends after it. Only a
 * position the engine names no move for ends the line there.
 */
export function fillBook(
  lesson: Lesson,
  evaluate: Evaluate,
): Promise<{ lesson: Lesson; report: FillReport }> {
  const evaluation = cachedEvaluation(evaluate);
  return fillBookWith(lesson, () => evaluation);
}

/** `fillBook`, asking each position's search (`searchAt`), which may already know positions. */
async function fillBookWith(
  lesson: Lesson,
  searchAt: (key: PositionKey) => CachedEvaluation,
): Promise<{ lesson: Lesson; report: FillReport }> {
  const lines = linesTo(lesson);
  const positions = { ...lesson.positions };
  const report = {
    filled: [] as { line: string; move: string; why: string }[],
    ended: [] as { line: string; moves: string[]; positions: number }[],
  };
  const start = startOf(lesson);
  const reached = new Set([positionKey(start)]);
  const queue = [{ line: [] as Uci[], pos: start }];
  for (let at = queue.shift(); at; at = queue.shift()) {
    const key = positionKey(at.pos);
    let position = positions[key];
    if (!position) continue;
    const learner = at.pos.turn === lesson.side;
    if (learner && needsBookMove(position.moves)) {
      const unmarked = position.moves.filter(({ mistake }) => !mistake);
      const pick = await pickBookMove(unmarked, at, searchAt(key), lesson.side);
      if (!pick) {
        const moves = position.moves.map(({ uci }) => san(at.pos, uci));
        const gone = endLine(lesson, positions, key, lines);
        report.ended.push({ line: sans(lesson, at.line), moves, positions: gone });
        continue;
      }
      const listed = position.moves.some(({ uci }) => uci === pick.uci);
      const moves = [
        ...position.moves.map((move) =>
          move.uci === pick.uci ? { ...move, book: true as const } : move,
        ),
        ...(listed ? [] : [{ uci: pick.uci, book: true as const }]),
      ];
      // Book moves first, like every position the importer writes.
      moves.sort((a, b) => Number(!!b.book) - Number(!!a.book));
      positions[key] = position = { ...position, moves };
      report.filled.push({
        line: sans(lesson, at.line),
        move: san(at.pos, pick.uci),
        why: pick.why,
      });
    }
    for (const { uci, book } of position.moves) {
      if (learner && !book) continue;
      const pos = played(at.pos, uci);
      if (reached.has(positionKey(pos))) continue;
      reached.add(positionKey(pos));
      queue.push({ line: [...at.line, uci], pos });
    }
  }
  return { lesson: { ...lesson, positions }, report };
}

/**
 * The book move `fillBook` picks at `at`, and why: one of the guide's moves
 * there, or the engine's own when it overrules them all; undefined when it
 * names none. `moves` leaves out marked mistakes.
 */
async function pickBookMove(
  moves: readonly LessonMove[],
  at: { line: readonly Uci[]; pos: Chess },
  evaluation: CachedEvaluation,
  side: Lesson['side'],
): Promise<{ uci: Uci; why: string } | undefined> {
  const before = await evaluation(at.line, at.pos);
  const judged = await Promise.all(
    moves.map(async ({ uci, notes }) => {
      const after = await evaluation([...at.line, uci], played(at.pos, uci));
      const quality = judgeMove(before, after, uci, side);
      const sound = !isMistake(quality);
      const main = !!notes?.some(({ text }) => MAIN.test(text));
      return { uci, sound, main, score: scoreFor(after.lines[0].evaluation, side) };
    }),
  );
  const main = judged.filter((move) => move.main);
  const preferred = judged.length === 1 ? judged[0] : main.length === 1 ? main[0] : undefined;
  if (preferred?.sound)
    return { uci: preferred.uci, why: judged.length === 1 ? 'only move' : 'called the main line' };
  const best = judged.filter(({ sound }) => sound).sort((a, b) => b.score - a.score)[0];
  if (best) return { uci: best.uci, why: "Stockfish's best of the guide's moves" };
  const own = before.lines[0].uci;
  return own === undefined ? undefined : { uci: own, why: ENGINES_OWN };
}

type CachedEvaluation = (line: readonly Uci[], pos: Chess) => Promise<FinalAnalysis>;

/** `evaluate`, asked once per position. */
function cachedEvaluation(evaluate: Evaluate): CachedEvaluation {
  const cache = new Map<PositionKey, Promise<FinalAnalysis>>();
  return (line, pos) => {
    const key = positionKey(pos);
    if (!cache.has(key)) cache.set(key, evaluate(line, key));
    return cache.get(key)!;
  };
}

/** Why the engine overrules `note`, checked in `pos` after `line`, or undefined when it doesn't. */
async function overruled(
  note: Note,
  pos: Chess,
  line: readonly Uci[],
  evaluation: CachedEvaluation,
): Promise<string | undefined> {
  for (const idea of note.ideas ?? []) {
    if (idea.type === 'evaluation') {
      const engine = (await evaluation(line, pos)).lines[0].evaluation;
      if (apart(idea.value, engine)) return `says ${idea.value}, engine ${describe(engine)}`;
    }
    if (idea.type === 'line') {
      const { reason } = await lineEnd(pos, line, idea.moves, idea.verdict, evaluation);
      if (reason) return `line ${reason}`;
    }
  }
  return undefined;
}

/**
 * How the engine scores the position where `moves` from `pos`, after `line`,
 * end, and why it overrules `verdict` there ("ends whiteWinning, engine 0.3"),
 * where it does.
 */
async function lineEnd(
  pos: Chess,
  line: readonly Uci[],
  moves: readonly Uci[],
  verdict: Verdict,
  evaluation: CachedEvaluation,
): Promise<{ engine: Evaluation; reason?: string }> {
  const end = moves.reduce(played, pos);
  const engine = (await evaluation([...line, ...moves], end)).lines[0].evaluation;
  return apart(verdict, engine)
    ? { engine, reason: `ends ${verdict}, engine ${describe(engine)}` }
    : { engine };
}

/**
 * Whether `text` (whose "you" is `learner`) states the guide's side (`said`)
 * of a corrected verdict and not the engine's. Other verdicts it states may
 * be about another position, such as the one before the mistake. Where both
 * name one side, only the size of the edge changed, which `textVerdicts`
 * can't read, so the note stays.
 */
function repeatsGuide(
  text: string,
  { said, engine }: { said: Verdict; engine: Verdict },
  learner: Color,
): boolean {
  const stated = textVerdicts(text, learner);
  return (
    direction(said) !== direction(engine) &&
    stated.has(direction(said)) &&
    !stated.has(direction(engine))
  );
}

/** Who `engine` has ahead: the side that erred (`erring`), the other, or neither. */
function leader(engine: Evaluation, erring: Color): 'erring' | 'punisher' | 'neither' {
  const step = engineStep(engine);
  if (step === 0) return 'neither';
  const whiteAhead = step > 0;
  return whiteAhead === (erring === 'white') ? 'erring' : 'punisher';
}

/**
 * How `search` (`engineCheck`'s deeper search, else its quick one) judges each
 * mark, by `markId`. It overrules a mark, reported in `dropped`, whose move is
 * best or good where it is played, or whose verdict is apart from the
 * engine's where its line ends while the move is only an inaccuracy or the
 * punishing side is not ahead there. Where the engine still calls the move a
 * mistake or blunder and the punishing side is ahead, the trap holds and only
 * its verdict was wrong: the mark stays with the engine's (`verdicts`). The
 * Italian's 5.Nxe4? d5, written as "equal", leaves Black 1.3 pawns up.
 */
async function judgeMarks(
  lesson: Lesson,
  lines: ReadonlyMap<PositionKey, { line: Uci[]; pos: Chess }>,
  search: CachedEvaluation,
  dropped: { line: string; text: string; reason: string }[],
): Promise<{
  overruled: Map<string, string>;
  verdicts: Map<string, Omit<CorrectedVerdict, 'droppedNotes'>>;
}> {
  const overruled = new Map<string, string>();
  const verdicts = new Map<string, Omit<CorrectedVerdict, 'droppedNotes'>>();
  for (const [key, position] of Object.entries(lesson.positions)) {
    const at = lines.get(key);
    if (!at) continue;
    for (const move of position.moves) {
      if (!move.mistake) continue;
      const mark = markId(key, move.uci);
      const judged = await judgeMark(lesson, key, at, move, search);
      if (judged && 'engine' in judged) {
        verdicts.set(mark, { mark, moves: [...at.line, move.uci], ...judged });
      } else if (judged) {
        overruled.set(mark, judged.reason);
        dropped.push({
          line: sans(lesson, at.line),
          text: `mistake ${san(at.pos, move.uci)}`,
          reason: judged.reason,
        });
      }
    }
  }
  return { overruled, verdicts };
}

/**
 * What `search` makes of the mark on `move` at `key` (`judgeMarks`):
 * why it goes, the verdict it takes instead of the guide's, or nothing.
 */
async function judgeMark(
  lesson: Lesson,
  key: PositionKey,
  at: { line: readonly Uci[]; pos: Chess },
  move: LessonMove,
  search: CachedEvaluation,
): Promise<{ reason: string } | { said: Verdict; engine: Verdict } | undefined> {
  const quality = judgeMove(
    await search(at.line, at.pos),
    await search([...at.line, move.uci], played(at.pos, move.uci)),
    move.uci,
    at.pos.turn,
  );
  if (quality === 'best' || quality === 'good') return { reason: `is ${quality}` };
  const said = move.mistake?.verdict;
  if (!said || said === 'losesMaterial') return undefined;
  const end = await lineEnd(at.pos, at.line, mistakeLine(lesson, key, move), said, search);
  if (!end.reason) return undefined;
  if (!isMistake(quality)) return { reason: `is only ${quality}, ${end.reason}` };
  const lead = leader(end.engine, at.pos.turn);
  if (lead !== 'punisher') {
    return {
      reason: `${end.reason}, ${lead === 'erring' ? 'the side that erred ahead' : 'neither side ahead'}`,
    };
  }
  return { said, engine: VERDICTS[engineStep(end.engine)] };
}

/** `lesson` with each mark in `verdicts` (by `markId`) given the engine's verdict. */
function withVerdicts(lesson: Lesson, verdicts: ReadonlyMap<string, { engine: Verdict }>): Lesson {
  if (verdicts.size === 0) return lesson;
  const positions = Object.fromEntries(
    Object.entries(lesson.positions).map(([key, position]) => [
      key,
      {
        ...position,
        moves: position.moves.map((move) => {
          const corrected = move.mistake && verdicts.get(markId(key, move.uci));
          return corrected
            ? { ...move, mistake: { ...move.mistake, verdict: corrected.engine } }
            : move;
        }),
      },
    ]),
  );
  return { ...lesson, positions };
}

/** The marks (`markId`) `note`, held at `at`, names. */
const namedMarks = (note: Note, at: PositionKey) =>
  note.ideas?.flatMap((idea) => (idea.type === 'mistake' ? [markId(at, idea.move)] : [])) ?? [];

/**
 * Each note of `lesson` with the position its ideas hold in: a position's
 * own, and a move's at the position it leads to.
 */
function* placedNotes(lesson: Lesson): Generator<{ at: PositionKey; note: Note }> {
  // The walk `allMoves` (transpositions.ts) does, which can't be imported
  // here: transpositions.ts imports this module.
  for (const [key, entry] of Object.entries(lesson.positions)) {
    for (const note of entry.notes ?? []) yield { at: key, note };
  }
  for (const [key, entry] of Object.entries(lesson.positions)) {
    const pos = parsePositionKey(key)!;
    for (const move of entry.moves) {
      for (const note of move.notes ?? []) yield { at: positionKey(played(pos, move.uci)), note };
    }
  }
}

/** The texts of `lesson`'s notes naming each mark, by `markId`. */
export function notesNaming(lesson: Lesson): Map<string, string[]> {
  const naming = new Map<string, string[]>();
  for (const { at, note } of placedNotes(lesson)) {
    for (const mark of namedMarks(note, at))
      naming.set(mark, [...(naming.get(mark) ?? []), note.text]);
  }
  return naming;
}

/**
 * `lesson` without the marks in `gone` (by `markId`), nor the notes that name
 * one, and those notes, each at the position its ideas hold in, with the marks
 * it goes for. `keep(mark, note)` returning false also drops a note naming a
 * mark that stays.
 */
export function withoutMarks(
  lesson: Lesson,
  gone: ReadonlySet<string>,
  keep?: (mark: string, note: Note) => boolean,
): { lesson: Lesson; dropped: { at: PositionKey; text: string; marks: string[] }[] } {
  const dropped: { at: PositionKey; text: string; marks: string[] }[] = [];
  if (gone.size === 0 && !keep) return { lesson, dropped };
  const notesOf = <T extends { readonly notes?: readonly Note[] }>(item: T, at: PositionKey): T => {
    const notes = item.notes?.filter((note) => {
      const marks = namedMarks(note, at).filter(
        (one) => gone.has(one) || (keep && !keep(one, note)),
      );
      if (marks.length > 0) dropped.push({ at, text: note.text, marks });
      return marks.length === 0;
    });
    const { notes: _notes, ...rest } = item;
    return (notes?.length ? { ...rest, notes } : rest) as T;
  };
  const positions: Record<PositionKey, LessonPosition> = {};
  for (const [key, entry] of Object.entries(lesson.positions)) {
    const pos = parsePositionKey(key)!;
    const moves = entry.moves.map((move) => {
      const { mistake, ...rest } = notesOf(move, positionKey(played(pos, move.uci)));
      return mistake && !gone.has(markId(key, move.uci)) ? { ...rest, mistake } : rest;
    });
    positions[key] = notesOf({ ...entry, moves }, key);
  }
  return { lesson: { ...lesson, positions }, dropped };
}

/** The scale from Black winning (-3) to White winning (3). */
const STEPS: Readonly<Record<Verdict, number>> = {
  blackWinning: -3,
  blackClearly: -2,
  blackSlightly: -1,
  equal: 0,
  whiteSlightly: 1,
  whiteClearly: 2,
  whiteWinning: 3,
};

/**
 * Where an engine evaluation falls on that scale: under half a pawn is
 * equal, under one slightly better, under two clearly, then winning.
 * Openings are judged loosely, since engines see more than a guide's glyph means.
 */
function engineStep({ score, pawns, mate }: Evaluation): number {
  // A checkmated position has mate 0, so the score says who won.
  if (mate !== undefined) return score > 0.5 ? 3 : -3;
  const size = [0.5, 1, 2].filter((limit) => Math.abs(pawns) >= limit).length;
  return Math.sign(pawns) * size;
}

/**
 * Whether `verdict` is two or more steps from the engine's, other than by
 * understating the same side's edge: "slightly worse" where the engine sees
 * a lost position still warns the learner rightly.
 */
function apart(verdict: Verdict, engine: Evaluation): boolean {
  const said = STEPS[verdict];
  const seen = engineStep(engine);
  const understated =
    said !== 0 && Math.sign(said) === Math.sign(seen) && Math.abs(said) < Math.abs(seen);
  return Math.abs(said - seen) >= 2 && !understated;
}

/** Whether a kept mistake (a gambit lesson's, a trappy side move) that leaves `engine` is still playable for `side`. */
const playable = (engine: Evaluation, side: Color) =>
  engine.mate === undefined && scoreFor(engine, side) >= GAMBIT_FLOOR;

/** The verdicts by step on the scale, from -3 (Black winning) to 3. */
const VERDICTS = Object.fromEntries(
  Object.entries(STEPS).map(([verdict, step]) => [step, verdict as Verdict]),
);

/** How a gambit note (`gambitNoteFor`) starts. */
const GAMBIT_NOTE_START = 'Stockfish calls this a mistake:';

/** Whether `note` is a gambit note: only the engine's verdict, which says nothing of the move's idea. */
export const isGambitNote = (note: Note) => note.text.startsWith(GAMBIT_NOTE_START);

/**
 * The note a gambit lesson's mistake gets: what Stockfish thinks of the
 * position it leaves, said to the learner, with that verdict as its badge.
 */
function gambitNoteFor(engine: Evaluation, side: Color): Note {
  const value = VERDICTS[engineStep(engine)];
  const { label, leader } = evaluationReading(engine);
  const standing =
    value === 'equal'
      ? 'the position is about level'
      : leader === side
        ? `you are still about ${label} pawns up`
        : `you are about ${label} pawns down`;
  return {
    text: `${GAMBIT_NOTE_START} ${standing}. You play it for attack and traps.`,
    ideas: [{ type: 'evaluation', value }],
  };
}

const describe = ({ pawns, mate }: Evaluation) =>
  mate === 0
    ? 'checkmate'
    : mate !== undefined
      ? `mate in ${mate}`
      : `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;

/** The lesson's start position, which the checker has read. */
export const startOf = (lesson: Lesson): Chess => parsePosition(lesson.start)!;

/** The first line (UCI) found to each position the lesson reaches, and the position. */
export function linesTo(lesson: Lesson): Map<PositionKey, { line: Uci[]; pos: Chess }> {
  const start = startOf(lesson);
  const found = new Map([[positionKey(start), { line: [] as Uci[], pos: start }]]);
  const queue = [...found.values()];
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const { uci } of lesson.positions[positionKey(next.pos)]?.moves ?? []) {
      const pos = played(next.pos, uci);
      const key = positionKey(pos);
      if (found.has(key)) continue;
      const at = { line: [...next.line, uci], pos };
      found.set(key, at);
      queue.push(at);
    }
  }
  return found;
}

/**
 * The positions a learner reaches playing only book moves, against any
 * opponent move the guide lists, from each of `from`: the lesson's start
 * unless given.
 */
export function bookReach(
  lesson: Lesson,
  from: readonly Chess[] = [startOf(lesson)],
): Set<PositionKey> {
  const reached = new Set(from.map(positionKey));
  const queue = [...from];
  for (let pos = queue.shift(); pos; pos = queue.shift()) {
    for (const { uci, book } of lesson.positions[positionKey(pos)]?.moves ?? []) {
      if (pos.turn === lesson.side && !book) continue;
      const after = played(pos, uci);
      const key = positionKey(after);
      if (reached.has(key)) continue;
      reached.add(key);
      queue.push(after);
    }
  }
  return reached;
}

/** The position after `uci`, which the checker has found legal. */
function played(pos: Chess, uci: Uci): Chess {
  const after = pos.clone();
  playMove(after, uci);
  return after;
}

export const san = (pos: Chess, uci: Uci) => playMove(pos.clone(), uci)!.san;

/** `line` from the lesson's start in SAN, like "1.d4 d5 2.c4". */
export function sans(lesson: Lesson, line: readonly Uci[]): string {
  return numberedLine(lineSans(line, startOf(lesson)), startPly(lesson));
}

/** The number of the lesson's first move as a ply (1 is White's first move). */
export function startPly(lesson: Lesson): number {
  const start = startOf(lesson);
  return plyOf(start.fullmoves, start.turn === 'black');
}

async function filter<T>(items: readonly T[], keep: (item: T) => Promise<boolean>): Promise<T[]> {
  const kept: T[] = [];
  for (const item of items) if (await keep(item)) kept.push(item);
  return kept;
}

/**
 * A lichess study's PGN as move trees: one chapter per PGN game, each move
 * with the positions around it and its comment as plain text.
 */
import type { Chess } from 'chessops/chess';
import {
  parseComment,
  parsePgn,
  startingPosition,
  type ChildNode,
  type PgnNodeData,
} from 'chessops/pgn';
import type { Color } from 'chessops/types';
import { makeSan } from 'chessops/san';
import { parseUci } from 'chessops/util';

import { positionKey, sanToUci } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { played } from './lessonWalk';
import { namedMoves, nextPly, NUMBER_SLACK, plainSan, readComment } from './text';

export interface Chapter {
  /** The chapter's name, as the study shows it. */
  readonly title: string;
  readonly start: Chess;
  /** The moves from the start; the first is the study's main line. */
  readonly moves: readonly StudyMove[];
  /**
   * The lesson source it comes from, as its index in the lesson's sources (0
   * when left out): where sources overlap, the earlier one's moves win.
   */
  readonly source?: number;
  /** Its source's URL when that is a video (`LessonSource.video`), which its moves' `watch` times point into. */
  readonly video?: string;
  /**
   * The ply of the move into the position the chapter's name starts at: its
   * name covers only the positions from there on. Before it, the chapter's
   * main line is its parent variation's (`withTitleMoves`: "Early ...Bf5" is
   * the London System until ...Bf5), or other chapters' when `cut`.
   */
  readonly namedFrom?: number;
  /**
   * Whether the chapter was cut out of a longer line at `namedFrom` (a
   * Wikibooks page's): the moves before belong to the chapters it was cut from.
   */
  readonly cut?: boolean;
  /**
   * Moves the chapter's name gives that it plays only on a side line ("Bayonet
   * Attack (4.g4)"): the lines from them are the chapter's own, like its main
   * line, where no main line goes (`withTitleMoves`).
   */
  readonly claims?: readonly StudyMove[];
  /**
   * The side the chapter was written for, when it is not the lesson's (a
   * London study read for the anti-London): its "you" is the learner's
   * opponent, and it recommends none of the learner's moves.
   */
  readonly writtenFor?: Color;
  /** With `writtenFor`, it books the learner's moves all the same (`StudySource.recommends`). */
  readonly recommends?: true;
  /** Its source plays the shared first moves again in every chapter (`StudySource.replays`). */
  readonly replays?: true;
}

export interface StudyMove {
  readonly uci: Uci;
  /** The move as the study wrote it, without check marks (see `plainSan`). */
  readonly san: string;
  /** 1 for White's first move, 2 for Black's reply, and so on. */
  readonly ply: number;
  readonly before: Chess;
  readonly after: Chess;
  readonly parent?: StudyMove;
  /** The moves that follow; the first is the study's main continuation. */
  readonly children: readonly StudyMove[];
  /** The study's comment on this move, without drawing commands; empty when none. */
  readonly comment: string;
  /** The study's annotation glyphs as PGN NAG numbers ($14 is 14; ? is 2). */
  readonly nags: readonly number[];
  /**
   * Seconds into the source's video (`Chapter.video`) where it explains what
   * the comment says, from a `[%ts 5:12]` in the comment.
   */
  readonly watch?: number;
  /**
   * Its comment is only the introduction of the line it begins, moved there
   * (`withLineIntros`): about the line, not the move, so another guide's note
   * on the move still has room beside it.
   */
  readonly intro?: true;
  /**
   * The moves after this one, in SAN, up to and including the first move of
   * the trap its comment warns about, where the lesson books this move
   * (`StudySource.trapStarts`): Wikibooks warns against 8.d4 in the Ruy Lopez
   * for 8...Nxd4 9.Nxd4 exd4 10.Qxd4?? c5, but the trap starts at 10.Qxd4.
   */
  readonly trapStart?: readonly string[];
}

/**
 * The position before the first move of the trap `move`'s comment warns
 * about, where that is not the next move (`StudyMove.trapStart`).
 */
export const trapPosition = (move: StudyMove): Chess | undefined =>
  move.trapStart && afterSans(move.after, move.trapStart.slice(0, -1));

/** `pos` after `sans`, or undefined where one is not legal. */
function afterSans(pos: Chess, sans: readonly string[]): Chess | undefined {
  let at = pos;
  for (const san of sans) {
    const uci = sanToUci(at, san);
    if (!uci) return undefined;
    at = played(at, uci);
  }
  return at;
}

/** NAGs that mark a move as a mistake: ?, ??, ?!. */
const DUBIOUS_NAGS = new Set([2, 4, 6]);

export const isDubious = (move: StudyMove) => move.nags.some((nag) => DUBIOUS_NAGS.has(nag));

/**
 * The chapters of `pgn` whose title `include` accepts, in study order. A
 * chapter set up from a position another chapter's moves reach (studies
 * that go on where the last chapter stopped) starts where that one does,
 * through those moves, which keep no comment: that chapter says it. One
 * whose position only a later chapter reaches waits for it. The lesson
 * starts where the first chapter not set up from a position does.
 */
export function parseStudy(pgn: string, include: (title: string) => boolean): Chapter[] {
  const games = parsePgn(pgn).flatMap((game) => {
    const title = game.headers.get('ChapterName') ?? game.headers.get('Event') ?? '';
    // A chapter left out may be set up from a position that isn't legal (a joke with no kings).
    if (!include(title)) return [];
    return [{ game, title, start: startingPosition(game.headers).unwrap() as Chess }];
  });
  if (games.length === 0) return [];
  const startKey = positionKey(
    (games.find(({ game }) => !game.headers.has('FEN')) ?? games[0]).start,
  );
  const chapters: Chapter[] = [];
  const studyIndex = new Map<Chapter, number>();
  const add = (chapter: Chapter, index: number) => {
    chapters.push(chapter);
    studyIndex.set(chapter, index);
  };
  const read = (index: number) => {
    const { game, title, start } = games[index];
    const lead = leadTo(chapters, start);
    if (lead) {
      const first = copyLead(lead, (end) =>
        readMoves(game.moves.children, end.after, end.ply + 1, end),
      );
      add({ title, start: chapters[0].start, moves: [first] }, index);
      return;
    }
    const namedFrom = Number(game.headers.get('NamedFrom')) || undefined;
    const moves = readMoves(game.moves.children, start, 1);
    add({ title, start, moves, ...(namedFrom && { namedFrom, cut: true }) }, index);
  };
  // Chapter `index` can be read once it starts at the lesson's start, or a read chapter leads there.
  const ready = (index: number) =>
    positionKey(games[index].start) === startKey || !!leadTo(chapters, games[index].start);
  let waiting = games.map((_, index) => index);
  // Pass after pass, while one reads a chapter.
  for (let count = Infinity; waiting.length < count;) {
    count = waiting.length;
    waiting = waiting.filter((index) => {
      if (!ready(index)) return true;
      read(index);
      return false;
    });
  }
  // No chapter reaches these: each keeps its own start.
  for (const index of waiting) read(index);
  return withStudyIntros(chapters.sort((a, b) => studyIndex.get(a)! - studyIndex.get(b)!));
}

/** `chapters`, in study order, with side-line intros moved against the chapters before each one. */
function withStudyIntros(chapters: readonly Chapter[]): Chapter[] {
  const known = new Set<string>();
  return chapters.map((chapter) => {
    const introduced = { ...chapter, moves: withLineIntros(chapter.moves, known) };
    for (const move of chapterMoves(introduced)) known.add(positionKey(move.after));
    return introduced;
  });
}

/**
 * `moves` with each side line's introduction on the move it introduces. A
 * comment opening a side line on a move that earlier chapters already play
 * (`known` holds the positions they reach), which names the move where that
 * line first goes somewhere new, introduces the line: "Before the Nf6 c5
 * line, its little brother" on 1...d5 belongs on 1...d5 2.Bf4 c5's c5.
 */
function withLineIntros(moves: readonly StudyMove[], known: ReadonlySet<string>): StudyMove[] {
  const edits = new Map<StudyMove, Edit>();
  const stack = [...moves];
  for (let move = stack.pop(); move; move = stack.pop()) {
    stack.push(...move.children);
    const siblings = move.parent?.children ?? moves;
    if (!move.comment || siblings[0] === move || !known.has(positionKey(move.after))) continue;
    let target = move;
    while (target.children.length === 1 && known.has(positionKey(target.after)))
      target = target.children[0];
    if (target === move || known.has(positionKey(target.after))) continue;
    const named = namedMoves(move.comment).some(
      ({ san, side, ply }) =>
        san === target.san &&
        (!side || side === target.before.turn) &&
        (!ply || Math.abs(ply - nextPly(target.before)) <= NUMBER_SLACK),
    );
    if (!named) continue;
    edits.set(move, { comment: '' });
    // Joined to the move's own comment, the whole note explains the move. No two intros share a
    // target: one on a move inside another's single-move chain would be its parent's only child.
    // One note gets one link: the target's own time, which its words explain, else the intro's.
    edits.set(target, {
      ...(target.comment
        ? { comment: `${move.comment}\n${target.comment}` }
        : { comment: move.comment, intro: true }),
      watch: target.watch ?? move.watch,
    });
  }
  return edits.size > 0 ? rebuilt(moves, edits) : [...moves];
}

/**
 * `chapters` with the moves `replies` names after each line, by the line's
 * moves in SAN from the start (`d4 d5 Bf4 Nf6 Nf3 c5 dxc5`): replies a study
 * names only in words where its line stops ("you play e6 and win the pawn
 * back"), read as its own moves. Throws for a line no chapter plays to its
 * end, so a changed study can't drop a reply unseen.
 */
export function withReplies(
  chapters: readonly Chapter[],
  replies: Readonly<Record<string, string>>,
): Chapter[] {
  const added = new Map<StudyMove, string>();
  for (const [line, reply] of Object.entries(replies)) {
    const [last] = lineEnds(chapters, line);
    if (!last) throw new Error(`No chapter plays ${line}, where a reply was named`);
    if (!sanToUci(last.after, reply)) throw new Error(`${reply} is not legal after ${line}`);
    added.set(last, reply);
  }
  return chapters.map((chapter) => ({
    ...chapter,
    moves: rebuilt(chapter.moves, new Map(), added),
  }));
}

/**
 * `chapters` with each commented move `trapStarts` names, by the line's moves
 * in SAN from the start, knowing where its comment's trap starts: the moves
 * after it in SAN, the last being the trap's first move (`StudyMove.trapStart`).
 * Throws for a line no chapter plays, or plays without a comment, or moves
 * that are not legal after it, as `withReplies` does.
 */
export function withTrapStarts(
  chapters: readonly Chapter[],
  trapStarts: Readonly<Record<string, string>>,
): Chapter[] {
  const edits = new Map<StudyMove, Edit>();
  for (const [line, moves] of Object.entries(trapStarts)) {
    const ends = lineEnds(chapters, line);
    if (ends.length === 0) throw new Error(`No chapter plays ${line}, where a trap starts later`);
    // A chapter that only leads to another's line plays it without comments.
    const commented = ends.filter((end) => end.comment);
    if (commented.length === 0) throw new Error(`${line} has no comment for its trap start`);
    const trapStart = moves.split(' ');
    for (const end of commented) {
      if (!afterSans(end.after, trapStart)) throw new Error(`${moves} is not legal after ${line}`);
      edits.set(end, { trapStart });
    }
  }
  return chapters.map((chapter) => ({ ...chapter, moves: rebuilt(chapter.moves, edits) }));
}

/**
 * `chapters` without the side lines `lines` names, each by its moves in SAN
 * from the start, the last one leaving the line the lesson keeps (a Queen's
 * Gambit introduction's joke `b3`, "You found the Easter Egg"), in every
 * chapter that plays it. Throws for a line no chapter plays, as `withReplies`
 * does.
 */
export function withoutLines(chapters: readonly Chapter[], lines: readonly string[]): Chapter[] {
  const left = new Set(
    lines.flatMap((line) => {
      const ends = lineEnds(chapters, line);
      if (ends.length === 0) throw new Error(`No chapter plays ${line}, which was left out`);
      return ends;
    }),
  );
  return chapters.map((chapter) => ({
    ...chapter,
    moves: rebuilt(chapter.moves, new Map(), new Map(), undefined, left),
  }));
}

/**
 * `chapters` without the comments on the last moves of `lines` (moves in SAN
 * from the start), in every chapter that comments there: a game chapter's
 * "This is a game of 2 grandmasters" on 1.e4, which would be the lesson's first
 * note. A side line's introduction is on the move `parseStudy` puts it on, not
 * where the PGN has it. Throws for a line no chapter comments on.
 */
export function withoutComments(chapters: readonly Chapter[], lines: readonly string[]): Chapter[] {
  const edits = new Map<StudyMove, Edit>(
    lines.flatMap((line) => {
      const commented = lineEnds(chapters, line).filter((move) => move.comment);
      if (commented.length === 0) throw new Error(`No chapter comments on ${line}`);
      return commented.map((move): [StudyMove, Edit] => [move, { comment: '' }]);
    }),
  );
  return chapters.map((chapter) => ({ ...chapter, moves: rebuilt(chapter.moves, edits) }));
}

/**
 * `chapters`, each named from the ply `namedFrom` and cut out of the longer
 * line there (`Chapter.cut`), unless its own `NamedFrom` header names it
 * from further on: a video's Greco Attack chapter starts at 7.Nc3, not at
 * 3...Bc5 with its Giuoco Piano chapter.
 */
export function withNamedFrom(chapters: readonly Chapter[], namedFrom: number): Chapter[] {
  return chapters.map((chapter) =>
    chapter.namedFrom ? chapter : { ...chapter, namedFrom, cut: true },
  );
}

/**
 * `chapters` without the comments on moves before `namedFrom`, the ply the
 * source's names start at, whatever ply a chapter's own name starts at: a
 * King's Gambit study's note on 1...e5 says White is about to play f4, wrong
 * in a lesson where 1.e4 e5 leads to other openings too, while a video's
 * Greco Attack chapter explains 4...Nf6 and 5.d4 before its name starts.
 */
export function withoutLeadComments(chapters: readonly Chapter[], namedFrom: number): Chapter[] {
  return chapters.map((chapter) => {
    const edits = new Map<StudyMove, Edit>();
    for (const move of chapterMoves(chapter))
      if (move.ply < namedFrom && move.comment) edits.set(move, { comment: '' });
    return edits.size > 0 ? { ...chapter, moves: rebuilt(chapter.moves, edits) } : chapter;
  });
}

/** The last move of `line` (moves in SAN from the start) in each chapter playing all of it. */
function lineEnds(chapters: readonly Chapter[], line: string): StudyMove[] {
  const sans = line.split(' ');
  return chapters.flatMap((chapter) => {
    const end = sans.reduce<StudyMove | undefined>(
      (at, san, i) => (i === 0 ? chapter.moves : at?.children)?.find((move) => move.san === san),
      undefined,
    );
    return end ? [end] : [];
  });
}

/** What `rebuilt` changes on a move. */
type Edit = Partial<Pick<StudyMove, 'comment' | 'intro' | 'trapStart' | 'watch'>>;

/**
 * Copies of `moves` and the moves after them, each with its `edits` applied,
 * and after it the reply (SAN) `replies` names for it, without the moves in
 * `left` and those after them.
 */
function rebuilt(
  moves: readonly StudyMove[],
  edits: ReadonlyMap<StudyMove, Edit>,
  replies: ReadonlyMap<StudyMove, string> = new Map(),
  parent?: StudyMove,
  left: ReadonlySet<StudyMove> = new Set(),
): StudyMove[] {
  return moves.flatMap((move) => {
    if (left.has(move)) return [];
    const children: StudyMove[] = [];
    const edit = edits.get(move);
    // A comment's video time goes with it: emptied, the comment leaves no time behind.
    const copy: StudyMove = {
      ...move,
      ...edit,
      ...(edit?.comment === '' && { watch: undefined }),
      parent,
      children,
    };
    children.push(...rebuilt(move.children, edits, replies, copy, left));
    const reply = replies.get(move);
    const uci = reply && sanToUci(move.after, reply);
    if (uci && !children.some((child) => child.uci === uci)) children.push(readReply(copy, uci));
    return copy;
  });
}

/** `uci` after `move`, a move without comment or glyphs. */
const readReply = (move: StudyMove, uci: Uci): StudyMove => ({
  uci,
  san: plainSan(makeSan(move.after, parseUci(uci)!)),
  ply: move.ply + 1,
  before: move.after,
  after: played(move.after, uci),
  parent: move,
  children: [],
  comment: '',
  nags: [],
});

/** Copies of `lead` without comments (a dubious move stays dubious), the last followed by the moves `rest` reads after it. */
function copyLead(
  lead: readonly StudyMove[],
  rest: (last: StudyMove) => StudyMove[],
  parent?: StudyMove,
): StudyMove {
  const [move, ...after] = lead;
  const children: StudyMove[] = [];
  const copy: StudyMove = { ...move, parent, children, comment: '' };
  children.push(...(after.length > 0 ? [copyLead(after, rest, copy)] : rest(copy)));
  return copy;
}

/** The moves from the first chapter's start to `pos` in a chapter read before; none for that start itself or a position none reaches. */
function leadTo(chapters: readonly Chapter[], pos: Chess): StudyMove[] | undefined {
  const key = positionKey(pos);
  if (chapters.length === 0 || positionKey(chapters[0].start) === key) return undefined;
  const start = positionKey(chapters[0].start);
  for (const chapter of chapters) {
    if (positionKey(chapter.start) !== start) continue;
    for (const move of chapterMoves(chapter)) {
      if (positionKey(move.after) !== key) continue;
      const lead: StudyMove[] = [];
      for (let at: StudyMove | undefined = move; at; at = at.parent) lead.unshift(at);
      return lead;
    }
  }
  return undefined;
}

function readMoves(
  nodes: readonly ChildNode<PgnNodeData>[],
  before: Chess,
  ply: number,
  parent?: StudyMove,
): StudyMove[] {
  return nodes.map((node) => {
    const uci = sanToUci(before, node.data.san);
    if (!uci) throw new Error(`Illegal move ${node.data.san} at ply ${ply}`);
    const after = played(before, uci);
    const comments = [...(node.data.startingComments ?? []), ...(node.data.comments ?? [])].map(
      videoMoment,
    );
    const watch = comments.find(({ at }) => at !== undefined)?.at;
    const children: StudyMove[] = [];
    const move: StudyMove = {
      uci,
      san: plainSan(node.data.san),
      ply,
      before,
      after,
      parent,
      children,
      comment: comments
        .map(({ text }) => readComment(parseComment(text).text))
        .filter(Boolean)
        .join('\n'),
      nags: node.data.nags ?? [],
      ...(watch !== undefined && { watch }),
    };
    children.push(...readMoves(node.children, after, ply + 1, move));
    return move;
  });
}

/**
 * A `[%ts 5:12]` (or `[%ts 1:02:05]`) in `comment` as seconds, and the comment
 * without it. Throws on a `[%ts` it cannot read, or a second one, which would
 * reach the learner as text.
 */
export function videoMoment(comment: string): { readonly text: string; readonly at?: number } {
  let at: number | undefined;
  const text = comment.replace(/\s*\[%ts ((?:\d+:)?[0-5]?\d:[0-5]\d)\]\s*/, (_, time: string) => {
    at = time.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
    return ' ';
  });
  if (text.includes('[%ts')) throw new Error(`Cannot read the video time in: ${comment}`);
  return { text: text.trim(), at };
}

/** `move` and the study's main continuation after it. */
export function* mainLine(move: StudyMove | undefined): Generator<StudyMove> {
  for (let at = move; at; at = at.children[0]) yield at;
}

/** Every move of `chapter`, each before the moves that follow it. */
export function* chapterMoves(chapter: Chapter): Generator<StudyMove> {
  const stack = [...chapter.moves].reverse();
  for (let move = stack.pop(); move; move = stack.pop()) {
    yield move;
    stack.push(...[...move.children].reverse());
  }
}

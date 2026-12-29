/**
 * The rules checker for lesson files: tests every fact a lesson states
 * against the board, so nothing false is drawn. Judgments come from the study
 * and are only checked to be legal or well formed: verdicts, evaluations,
 * risk tags, and a threat's answer. The importer (scripts/import-study)
 * drops ideas that fail it; a test runs it on every lesson the app ships.
 */
import { attacks, between, pawnAttacks, ray } from 'chessops/attacks';
import type { Board } from 'chessops/board';
import { Chess } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
import {
  COLORS,
  type Color,
  FILE_NAMES,
  type NormalMove,
  type Piece,
  type Square,
} from 'chessops/types';
import { makeSquare, opposite, parseSquare, parseUci } from 'chessops/util';

import { MISTAKE_LOSS } from '@/analysis/quality';
import { isMaiaRating } from '@/maia/ratings';
import { balance, pieceWorth, points, VALUES } from '@/game/material';
import { MOVE_END, MOVE_START, WRITTEN_MOVE } from '@/game/notation';
import {
  gameResult,
  parsePosition,
  parsePositionKey,
  positionKey,
  recordedMove,
  takenRole,
  withTurn,
} from '@/game/replay';

import {
  AI_EFFORTS,
  AI_MODELS,
  type AiWriter,
  EVALUATIONS,
  IMBALANCE_KINDS,
  MAX_NOTE_WORDS,
  MAX_SETUP_NAME_WORDS,
  onDomain,
  RELATIONS,
  RISKS,
  type FileFeature,
  type Idea,
  type Imbalance,
  type Lesson,
  type LessonMove,
  type LessonPosition,
  type Line,
  type Mistake,
  type MistakeIdea,
  type Note,
  type Plan,
  type Pressure,
  type Purpose,
  isBestDefence,
  type SetupMove,
  type SetupNode,
  type Structure,
  type StructureFeature,
  type Threat,
  type Uci,
  type VariationId,
} from './lesson';
import { needsBookMove } from './cleanRun';
import { isGuideOrderLine, mistakeLine } from './mistakes';
import { setupBoards } from './opportunities';
import { guideMove, isMetReply, offGuide } from './select';
import { nestsAt } from './setupTree';
import { thinInSomeBand } from './share';
import {
  filePawnCount,
  isBackward,
  isIsolated,
  isOutpost,
  isPassed,
  isPawnChain,
  isWeakSquare,
  pawnSteps,
  spaceSquares,
  stopSquare,
} from './pawns';
import { PlanBoard } from './plan';
import { reachable } from './reachable';

/** One thing wrong with a lesson, and where: a path into the file. */
export interface LessonProblem {
  readonly path: string;
  readonly message: string;
}

/**
 * Why `idea` is false in `pos`, or undefined if it holds. `pos` is the note's
 * position, or the position after the note's move (see `Idea`).
 */
export function checkIdea(idea: Idea, pos: Chess): string | undefined {
  try {
    CHECKS[idea.type](pos, idea as never);
    return undefined;
  } catch (error) {
    if (error instanceof Rejection) return error.message;
    if (error instanceof TypeError) return `malformed ${idea?.type ?? 'idea'}: ${error.message}`;
    throw error;
  }
}

type Report = (path: string, message: string) => void;

/** Everything wrong with `lesson`; empty when it is sound. */
export function checkLesson(lesson: Lesson): LessonProblem[] {
  const problems: LessonProblem[] = [];
  const report: Report = (path, message) => problems.push({ path, message });

  if (!COLORS.includes(lesson.side)) report('side', `${lesson.side} is not a color`);
  if (lesson.walk) report('walk', "only an opportunity guide's walk names its lesson");
  checkPopularity(lesson, report);
  checkSources(lesson, report);
  checkVariations(lesson, report);

  const start = parsePosition(lesson.start);
  if (!start) {
    report('start', `${lesson.start} is not a legal position`);
    return problems;
  }
  const startKey = positionKey(start);
  if (!(startKey in lesson.positions)) report('start', `has no entry in positions (${startKey})`);

  const children = new Map<string, string[]>();
  /** Where the learner goes playing only book moves, against any opponent move. */
  const bookChildren = new Map<string, string[]>();
  /** The learner's positions without a book move. */
  const unbooked = new Set<string>();
  /** The cues the opponent's marked mistakes set up, by the position each mark is played in. */
  const cues = new Map<string, readonly CueReply[]>();
  for (const [key, entry] of Object.entries(lesson.positions)) {
    const checked = checkPosition(lesson, key, entry, report);
    if (!checked) continue;
    const { learner, next } = checked;
    if (checked.cues.length > 0) cues.set(key, checked.cues);
    children.set(
      key,
      next.map(({ key: to }) => to),
    );
    bookChildren.set(
      key,
      next.filter(({ book }) => book || !learner).map(({ key: to }) => to),
    );
    if (learner && needsBookMove(entry.moves)) unbooked.add(key);
  }
  // A set-up's payoff counts from the best-play scores at it, before its entering move and at the board.
  for (const key of setupBoards(lesson)) {
    if (lesson.positions[key].bestPlay === undefined)
      report(
        `positions[${JSON.stringify(key)}]`,
        'needs the best-play score, as a set-up lies ahead',
      );
  }
  const reached = reachable(startKey, children);
  for (const key of children.keys()) {
    if (!reached.has(key))
      report(`positions[${JSON.stringify(key)}]`, 'is not reachable from start');
  }
  for (const key of reachable(startKey, bookChildren)) {
    // A learner who has played only book moves must have one to play next.
    if (unbooked.has(key))
      report(`positions[${JSON.stringify(key)}]`, 'is inside the book but has no book move');
    // The cue card counts a mark's reply as punishing it (`ReachedCue.found`), and a
    // clean run counts only book moves: where a clean run reaches the cue, the
    // two must agree.
    for (const { path, cueKey, reply } of cues.get(key) ?? []) {
      const move = guideMove(lesson, cueKey, reply);
      // A reply the guide lacks is reported on the mark's line (`checkMistake`), not here.
      if (move && !move.book)
        report(path, `a clean run reaches its cue, so its reply ${reply} must be a book move`);
    }
  }
  return problems;
}

/** A cue an opponent's marked mistake sets up: the mark's path, the position after it, and its stored line's reply. */
interface CueReply {
  readonly path: string;
  readonly cueKey: string;
  readonly reply: Uci;
}

/**
 * Checks one entry of `lesson.positions`, and returns whether it is the
 * learner's turn, the keys its moves lead to and the cues its marks set up,
 * or undefined when `key` is not a position key.
 */
function checkPosition(
  lesson: Lesson,
  key: string,
  entry: LessonPosition,
  report: Report,
): { learner: boolean; next: { key: string; book: boolean }[]; cues: CueReply[] } | undefined {
  const at = `positions[${JSON.stringify(key)}]`;
  const pos = parsePositionKey(key);
  if (!pos) {
    report(at, 'key is not a position key (FEN without move counters, see positionKey)');
    return undefined;
  }
  if (!(entry.variation in lesson.variations)) {
    report(`${at}.variation`, `${entry.variation} is not in variations`);
  }
  checkPerBand(lesson, entry.games, COUNT, `${at}.games`, report);
  checkScores(lesson, entry, pos, at, report);
  checkNotes(lesson, entry.notes, pos, `${at}.notes`, report);
  const learner = pos.turn === lesson.side;
  const next: { key: string; book: boolean }[] = [];
  const cues: CueReply[] = [];
  const seen = new Set<string>();
  entry.moves.forEach((move, i) => {
    const path = `${at}.moves[${i}]`;
    if (seen.has(move.uci)) report(path, `${move.uci} is listed twice`);
    seen.add(move.uci);
    const after = checkMove(lesson, pos, entry, move, path, report);
    if (!after) return;
    const afterKey = positionKey(after);
    next.push({ key: afterKey, book: !!move.book });
    if (move.mistake) {
      checkMistake(lesson, pos, move, move.mistake, `${path}.mistake`, report);
      // Only a stored line can pick an unbooked reply: the guide's choice rule
      // (`guideOrder`) plays a book move wherever the cue has one, and a cue
      // with none is already reported as inside the book without one.
      const [reply] = move.mistake.line ?? [];
      if (!learner && reply !== undefined)
        cues.push({ path: `${path}.mistake`, cueKey: afterKey, reply });
    }
    checkNotes(lesson, move.notes, after, `${path}.notes`, report);
  });
  return { learner, next, cues };
}

/** Hosts whose text is CC BY-SA 4.0 (Wikimedia projects): a lesson adapting it must say so. */
const SHARE_ALIKE_HOSTS = ['wikibooks.org', 'wikipedia.org'];

/**
 * Whether `momentUrl` can start the video at `url` at a moment: one YouTube
 * video (`youtube.com/watch?v=` or `youtu.be/<id>`) with no start or
 * fragment of its own.
 */
const isMomentable = (url: URL) =>
  url.protocol === 'https:' &&
  ((onDomain(url, 'youtube.com') && url.pathname === '/watch' && url.searchParams.has('v')) ||
    (onDomain(url, 'youtu.be') && /^\/[\w-]+$/.test(url.pathname))) &&
  !url.hash &&
  !['t', 'start'].some((key) => url.searchParams.has(key));

function checkSources({ sources }: Lesson, report: Report) {
  if (sources.length === 0) report('sources', 'needs at least one source');
  sources.forEach(({ title, author, url, license, video }, i) => {
    const at = `sources[${i}]`;
    if (!title.trim() || !author.trim()) report(at, 'needs a title and an author');
    if (sources.findIndex((other) => other.url === url) < i)
      report(`${at}.url`, `${url} is listed twice`);
    // Not URL.parse, which Node 22.0 lacks.
    const parsed = URL.canParse(url) ? new URL(url) : undefined;
    if (!parsed?.hostname) return report(`${at}.url`, `${url} is not a web address`);
    if (!license && SHARE_ALIKE_HOSTS.some((domain) => onDomain(parsed, domain))) {
      report(`${at}.license`, `is required for ${parsed.hostname}, whose text is share-alike`);
    }
    if (license && (!license.name.trim() || !URL.canParse(license.url))) {
      report(`${at}.license`, 'needs a name and a URL');
    }
    if (video && !isMomentable(parsed)) {
      report(
        `${at}.url`,
        `${url} is not a YouTube video without a start time, which notes can link into`,
      );
    }
  });
}

function checkVariations(lesson: Lesson, report: Report) {
  const roots = Object.keys(lesson.variations).filter(
    (id) => lesson.variations[id].parent === undefined,
  );
  if (roots.length !== 1)
    report('variations', `need exactly one without a parent, found ${roots.length}`);
  for (const [id, variation] of Object.entries(lesson.variations)) {
    const at = `variations[${JSON.stringify(id)}]`;
    if (!variation.name.trim()) report(`${at}.name`, 'is empty');
    const ancestors = new Set([id]);
    for (
      let parent = variation.parent;
      parent !== undefined;
      parent = lesson.variations[parent]?.parent
    ) {
      if (!(parent in lesson.variations)) {
        report(`${at}.parent`, `${parent} is not in variations`);
        break;
      }
      if (ancestors.has(parent)) {
        report(`${at}.parent`, 'variations form a cycle');
        break;
      }
      ancestors.add(parent);
    }
  }
  const named = namedVariations(lesson);
  for (const id of Object.keys(lesson.variations)) {
    if (!named.has(id))
      report(`variations[${JSON.stringify(id)}]`, 'names no position, in it or under it');
  }
}

/**
 * The variations that name a position, or hold one that does. Every other
 * name is a leftover: the opening list leaves it out and nothing shows it.
 */
export function namedVariations({ variations, positions }: Lesson): Set<VariationId> {
  const named = new Set<VariationId>();
  for (const { variation } of Object.values(positions)) {
    for (
      let id: VariationId | undefined = variation;
      id && !named.has(id);
      id = variations[id]?.parent
    )
      named.add(id);
  }
  return named;
}

/** The position after `move`, or undefined after reporting why it is wrong. */
function checkMove(
  lesson: Lesson,
  pos: Chess,
  entry: LessonPosition,
  move: LessonMove,
  path: string,
  report: Report,
): Chess | undefined {
  const { games, estimate, risk } = move;
  if (move.book && pos.turn !== lesson.side)
    report(`${path}.book`, `only ${lesson.side}'s moves are book moves`);
  if (move.found && !move.book) report(`${path}.found`, 'only book moves come from an opportunity');
  if (move.guided) report(`${path}.guided`, "only an opportunity guide's walk plays guide moves");
  if (move.share !== undefined)
    report(`${path}.share`, "only a saved set-up's walk counts by share");
  checkPerBand(lesson, games, COUNT, `${path}.games`, report);
  checkEstimate(lesson, entry, estimate, `${path}.estimate`, report);
  const riskProblem = risk === undefined ? undefined : notOneOf(RISKS, risk);
  if (riskProblem) report(`${path}.risk`, riskProblem);
  return legalAfter(pos, move.uci, path, report);
}

/** Checks the query `lesson`'s `popularity` names and the sources it must give with it. */
function checkPopularity(lesson: Lesson, report: Report) {
  if (!lesson.popularity) return;
  const { ratingBands: bands, answered, unanswered, maia } = lesson.popularity;
  if (!bands.every((band, i) => isCount(band) && (i === 0 || band > bands[i - 1])))
    report('popularity.ratingBands', 'must be whole numbers in ascending order');
  if (answered && !(isDate(answered.from) && isDate(answered.to) && answered.from <= answered.to))
    report('popularity.answered', 'must be two ISO dates, the earlier first');
  if (!answered && hasGames(lesson))
    report('popularity.answered', 'must date the answers that gave the moves their games');
  if (!isCount(unanswered)) report('popularity.unanswered', 'must be a whole count');
  if (maia?.length !== bands.length || !maia.every(isMaiaRating))
    report('popularity.maia', 'needs one Maia network per rating band');
}

/** Whether `text` is a date as ISO 8601 writes it, like `2026-12-14`. */
export const isDate = (text: string) =>
  /^\d{4}-\d\d-\d\d$/.test(text) &&
  !Number.isNaN(Date.parse(text)) &&
  new Date(text).toISOString().startsWith(text);

const countsGames = (games?: readonly number[]) => games?.some((n) => n > 0) ?? false;

/** Whether any position or move of `lesson`, set-up lines included, counts a game. */
const hasGames = (lesson: Lesson) =>
  Object.values(lesson.positions).some(
    ({ games, moves, setup }) =>
      countsGames(games) ||
      moves.some((move) => countsGames(move.games)) ||
      (setup?.lines !== undefined && lineHasGames(setup.lines)),
  );

const lineHasGames = (node: SetupNode): boolean =>
  countsGames(node.games) ||
  node.moves.some(
    (move) => countsGames(move.games) || (move.then !== undefined && lineHasGames(move.then)),
  );

/** The position after `uci`, or undefined after reporting why it is no legal move in `pos`. */
function legalAfter(pos: Chess, uci: Uci, path: string, report: Report): Chess | undefined {
  try {
    return played(pos, [uci]);
  } catch (error) {
    if (!(error instanceof Rejection)) throw error;
    report(`${path}.uci`, error.message);
    return undefined;
  }
}

const isCount = (n: number) => Number.isInteger(n) && n >= 0;
/** Whether `n` is an expected score: a number from 0 to 1. */
const isScore = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1;

/**
 * Checks values stored per rating band: one per entry of
 * `Lesson.popularity.ratingBands`, each passing `valid` (`what` says what
 * one must be); absent only where not `required`.
 */
function checkPerBand(
  lesson: Lesson,
  values: readonly number[] | undefined,
  [valid, what]: readonly [(n: number) => boolean, string],
  path: string,
  report: Report,
  required = false,
) {
  if (!values) {
    if (required) report(path, `needs ${what} per rating band`);
    return;
  }
  const bands = lesson.popularity?.ratingBands;
  if (!bands) report(path, 'needs popularity in the lesson');
  else if (values.length !== bands.length || !values.every(valid))
    report(path, `needs ${what} per rating band`);
}

/**
 * Maia's estimate stands in for a band's share only where too few of some
 * band's games reach the position, and there it is required.
 */
function checkEstimate(
  lesson: Lesson,
  entry: LessonPosition | SetupNode,
  estimate: readonly number[] | undefined,
  path: string,
  report: Report,
) {
  const thin = thinInSomeBand(entry);
  checkPerBand(lesson, estimate, SHARE, path, report, thin);
  if (estimate && !thin)
    report(path, "is only where too few of some band's games reach the position");
}

const COUNT = [isCount, 'one whole count'] as const;
const SCORE = [isScore, 'one expected score from 0 to 1'] as const;
const SHARE = [isScore, 'one share from 0 to 1'] as const;
/** A mistake's cost (`Mistake.cost`): what it gives away, from `MISTAKE_LOSS` to 1. */
const MISTAKE_COST = [
  (cost: number) => cost >= MISTAKE_LOSS && isScore(cost),
  `from ${MISTAKE_LOSS} (a mistake) to 1`,
] as const;

/** Checks that the app knows the model and effort credited at `path`. */
function checkWriter({ model, effort }: AiWriter, path: string, report: Report) {
  const modelProblem = notOneOf(Object.keys(AI_MODELS), model);
  if (modelProblem) report(`${path}.model`, modelProblem);
  const effortProblem = effort !== undefined && notOneOf(AI_EFFORTS, effort);
  if (effortProblem) report(`${path}.effort`, effortProblem);
}

/**
 * Checks a position's best-play score and set-up measure: scores in range,
 * one per rating band, a set-up's own best-play score (its payoff counts
 * from it), a marked reply there (the mistake that makes it one), its
 * lines from `pos`, the position's board (`checkLines`), and its name and
 * generated idea, which need lines to show in and which the board there
 * holds to a note's rules.
 */
function checkScores(
  lesson: Lesson,
  entry: LessonPosition,
  pos: Chess,
  at: string,
  report: Report,
) {
  const { bestPlay, setup, moves } = entry;
  if (bestPlay !== undefined && !isScore(bestPlay))
    report(`${at}.bestPlay`, 'must be an expected score from 0 to 1');
  if (!setup) return;
  // Unlike other per-band values, a set-up's are never left out.
  for (const field of ['won', 'score', 'cost'] as const)
    checkPerBand(lesson, setup[field], SCORE, `${at}.setup.${field}`, report, true);
  if (Array.isArray(setup.won) && Array.isArray(setup.score))
    setup.won.forEach((won, i) => {
      if (won === 0 && setup.score[i] !== 0)
        report(`${at}.setup.score[${i}]`, 'must be 0 where no line is won');
    });
  if (!moves.some((move) => move.mistake))
    report(`${at}.setup`, 'needs a marked mistake among its moves');
  if (setup.lines) checkLines(lesson, setup.lines, pos, entry, `${at}.setup.lines`, report);
  const named = setup.name === undefined ? undefined : setupNameProblem(setup.name);
  if (named) report(`${at}.setup.name`, named);
  if (setup.namedBy) {
    if (setup.name === undefined) report(`${at}.setup.namedBy`, 'is on a set-up without a name');
    checkWriter(setup.namedBy, `${at}.setup.namedBy`, report);
  } else if (setup.name !== undefined && !setup.idea)
    report(
      `${at}.setup.namedBy`,
      'is missing on a name with no idea, so the app could not credit it',
    );
  // Only a set-up with lines has a guide to show them.
  if (!setup.lines && (setup.name !== undefined || setup.idea))
    report(`${at}.setup`, 'has a name or idea but no lines, so no guide shows them');
  if (setup.idea) {
    if (!setup.idea.generated) report(`${at}.setup.idea`, 'must be generated: no guide wrote it');
    checkNote(lesson, setup.idea, pos, `${at}.setup.idea`, report);
  }
}

/**
 * Checks a set-up's lines (`SetupMeasure.lines`) from the set-up `pos`, where
 * the guide has `marked` moves and White's best-play score is `bestPlay`:
 * legal moves, counts on the erring side's turns only, one move and any end
 * on the punishing side's, mistakes' costs in range and matching the set-up's
 * own marks, each mistake followed by the move that punishes it, no line
 * going on past another set-up storing lines (`endAtSetups`), and the
 * set-up's best-play score exactly once, after one of its replies.
 */
function checkLines(
  lesson: Lesson,
  lines: SetupNode,
  pos: Chess,
  { moves: marked, bestPlay }: LessonPosition,
  at: string,
  report: Report,
) {
  let scored = 0;
  const setupKey = positionKey(pos);
  const visit = (node: SetupNode, here: Chess, path: string, depth: number) => {
    const erring = depth % 2 === 0;
    if (node.bestPlay !== undefined) {
      scored++;
      if (depth !== 1) report(`${path}.bestPlay`, "is only after one of the set-up's replies");
      else if (node.bestPlay !== bestPlay)
        report(`${path}.bestPlay`, "must be the set-up's best-play score");
    }
    checkLineNode(lesson, node, here, erring, path, report);
    node.moves.forEach((move, i) => {
      const where = `${path}.moves[${i}]`;
      checkLineMove(lesson, node, move, erring, where, report);
      if (depth === 0 && move.cost !== undefined) {
        const mark = marked.find(({ uci }) => uci === move.uci)?.mistake;
        if (mark?.cost !== move.cost) report(`${where}.cost`, "must be the set-up's mark's cost");
      }
      if (!erring && node.end && move.then) report(`${where}.then`, 'is past the end of the line');
      const after = legalAfter(here, move.uci, where, report);
      // One position stores one tree: the guide reads a set-up's own lines there.
      if (!erring && after && move.then && nestsAt(lesson, setupKey, positionKey(after)))
        report(`${where}.then`, 'goes on past another set-up that stores its own lines');
      if (after && move.then) visit(move.then, after, `${where}.then`, depth + 1);
      // Over by the board alone, the fifty-move rule too, as the walk's `resultAt` reads it.
      else if (after && erring && move.cost !== undefined && !gameResult(after, 1))
        report(`${where}.then`, 'needs the move that punishes the mistake');
    });
  };
  visit(lines, pos, at, 0);
  if (scored !== 1)
    report(
      at,
      scored
        ? 'holds more than one best-play score'
        : "needs the best-play score after the set-up's best defence",
    );
}

/** Checks one position of a set-up's lines at `pos`, apart from its moves: what each side's turn may hold. */
function checkLineNode(
  lesson: Lesson,
  { games, moves, end }: SetupNode,
  pos: Chess,
  erring: boolean,
  path: string,
  report: Report,
) {
  const seen = new Set<Uci>();
  moves.forEach(({ uci }, i) => {
    if (seen.has(uci)) report(`${path}.moves[${i}]`, `${uci} is listed twice`);
    seen.add(uci);
  });
  if (!erring) {
    if (games) report(`${path}.games`, 'is only where the erring side moves');
    if (moves.length > 1) report(`${path}.moves`, 'holds one move where the punishing side moves');
    if (end && pos.isEnd()) report(`${path}.end`, 'is on a position whose game is over');
    return;
  }
  checkPerBand(lesson, games, COUNT, `${path}.games`, report, true);
  if (end) report(`${path}.end`, 'is only where the punishing side moves');
  if (!games || !moves.every((move) => move.games)) return;
  games.forEach((reached, band) => {
    const played = moves.reduce((total, move) => total + (move.games![band] ?? 0), 0);
    if (played > reached) report(`${path}.games[${band}]`, 'is fewer than its moves were played');
  });
}

/**
 * Checks one move of a set-up's lines: counts, Maia's estimate (exactly where
 * some band's games are too few) and a cost on the erring side's moves only,
 * each but the best defence one some band plays enough at the position
 * (`isMetReply`), as the importer keeps them.
 */
function checkLineMove(
  lesson: Lesson,
  node: SetupNode,
  move: SetupMove,
  erring: boolean,
  path: string,
  report: Report,
) {
  const { games, cost, estimate } = move;
  if (!erring) {
    if (games || estimate || cost !== undefined)
      report(path, 'a punishing move carries no games, estimate or cost');
    return;
  }
  checkPerBand(lesson, games, COUNT, `${path}.games`, report, true);
  checkEstimate(lesson, node, estimate, `${path}.estimate`, report);
  if (games && !isMetReply(node, move) && !isBestDefence(move))
    report(`${path}.games`, 'is rare or thin in every band, which only the best defence may be');
  const [isCost, range] = MISTAKE_COST;
  if (cost !== undefined && !isCost(cost)) report(`${path}.cost`, `must be ${range}`);
}

/**
 * Checks the marker on `move`, legal in `pos`: its numbers in range, its
 * stored line made of guide moves and stored only where the guide's choice
 * rule plays another, and its verdict true of the line (`trapProblem`).
 */
function checkMistake(
  lesson: Lesson,
  pos: Chess,
  move: LessonMove,
  { cost, gain, name, verdict, line }: Mistake,
  path: string,
  report: Report,
) {
  if (move.book) report(path, BOOK_MARK);
  // A trap a study drew (it carries the study's verdict) holds whatever Stockfish measures; a find is a mistake.
  const [isCost, range] = verdict === undefined ? MISTAKE_COST : [isScore, 'from 0 to 1'];
  if (cost !== undefined && !isCost(cost)) report(`${path}.cost`, `must be ${range}`);
  checkPerBand(lesson, gain, SCORE, `${path}.gain`, report);
  if (name !== undefined && !name.trim()) report(`${path}.name`, 'is empty');
  const key = positionKey(pos);
  if (line) {
    const off = offGuide(lesson, pos, [move.uci, ...line]);
    if (off !== undefined)
      report(`${path}.line[${off - 1}]`, 'is not a guide move at its position');
    else if (isGuideOrderLine(lesson, key, [move.uci, ...line]))
      report(`${path}.line`, 'is the line the guide gives anyway, so it is left out');
  }
  const problem = verdict && verdictProblem(lesson, pos, move, verdict);
  if (problem) report(`${path}.verdict`, problem);
}

/** The checker's problem with a mark on a book move. */
export const BOOK_MARK = 'marks a book move, which the guide recommends';

/** What's wrong with `verdict` as said of the line marked by `move`, legal in `pos`, if anything. */
export const verdictProblem = (
  lesson: Lesson,
  pos: Chess,
  move: LessonMove,
  verdict: Exclude<Mistake['verdict'], undefined>,
) => trapProblem(pos, mistakeLine(lesson, positionKey(pos), move), verdict);

const MOVE = new RegExp(String.raw`${MOVE_START}${WRITTEN_MOVE}${MOVE_END}`, 'g');
/** Four moves with only whitespace between them: a line in notation, like `7.Nxd4 Nc5 8.Bc4 Nbd7`. */
const NOTATION_LINE = new RegExp(
  String.raw`${MOVE_START}${WRITTEN_MOVE}(?:\s+${WRITTEN_MOVE}){3}${MOVE_END}`,
);
/** Words that only join moves in a list, like `...Bf5, then play ...e6 and ...c5`. */
const LIST_WORDS = /\b(?:and|then|or|play)\b/gi;

/**
 * What is wrong with note `text` written as moves instead of words, if
 * anything. A note puts a line in words; its idea draws the moves.
 */
export function notationProblem(text: string): string | undefined {
  if (NOTATION_LINE.test(text)) return 'writes a line of moves in notation';
  const hasMove = text.search(MOVE) >= 0;
  if (hasMove && !/[a-z]{2}/i.test(text.replace(MOVE, ' ').replace(LIST_WORDS, ' ')))
    return 'is only a list of moves';
  return undefined;
}

/**
 * Words that point outside the lesson, to the study a note came from or
 * another one, which the learner never sees: "see chapter 12", "the most
 * important section", "the heart button", "the video" a study links, "covered
 * in a different study". "Study" counts after a word that singles out a study
 * ("the", "another", "a different"), with at most one word between, so "study
 * it carefully" and "your study of the centre" pass.
 * The checker refuses a false hit (a "queenside section", "the players study
 * the line") like any other, so the importer asks for a new wording first.
 */
const STUDY_MENTION =
  /\b(?:chapters?|sections?|buttons?|videos?)\b|\b(?:a|an|the|this|that|these|those|our|my|another|other|separate|different|next|previous)\s+(?:\w+\s+)?stud(?:y|ies)\b/i;

/** Whether note `text` points to the study it came from. */
export const pointsToStudy = (text: string) => STUDY_MENTION.test(text);

/** What is wrong with `note`'s text, or undefined. */
export const noteTextProblem = ({ generated, text }: Pick<Note, 'generated' | 'text'>) =>
  (generated ? generatedTextProblem : guideTextProblem)(text);

/**
 * What is wrong with any note's text, or undefined: empty, too long, written
 * in notation, or pointing to the study.
 */
function guideTextProblem(text: string): string | undefined {
  const length = lengthProblem(text, MAX_NOTE_WORDS);
  if (length) return length;
  const notation = notationProblem(text);
  if (notation) return notation;
  if (pointsToStudy(text)) return 'points to the study it came from';
  return undefined;
}

/** Why `text` is empty or over `most` words, or undefined. */
function lengthProblem(text: string, most: number): string | undefined {
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words === 0) return 'is empty';
  return words > most ? `has ${words} words (most ${most})` : undefined;
}

/**
 * Where a piece stands or goes, just before "edge": "on the", "to the", "leaves the", and of "an"
 * only "on an" ("trapped on an edge"), since "This leads to an edge" is a verdict.
 */
const PLACE = String.raw`\b(?:(?:on|to|from|along|toward) the|on an|leaves the) `;
/** The pieces board talk names. */
const PIECE = String.raw`(?:pawn|piece|knight|bishop|rook|queen)`;
/**
 * What winning or losing takes in board talk: "the e5 pawn", "time", "material", "the exchange",
 * "your own", "it", "back the piece". A bare "one" is no piece ("winning one"), but "one back" is.
 */
const TAKEN = String.raw`(?:back\s+)?(?:time|material|the exchange|your own|it|one back|(?:(?:the|a)\s+)?(?:[a-h][1-8]\s+)?${PIECE})`;
/**
 * The word that may follow what is taken: none (the clause ends), or one generated notes go on
 * with: back, for, on, in, you, White, Black, retreating ("for a bishop", "you gave up"). Any
 * other word fails closed, since it may name a game ("the rook endgame"). Only that one word is
 * checked, so a game named further on ("in the rook endgame") passes: the prompt keeps models
 * from verdicts, and this rule only backs it up.
 */
const AFTER_TAKEN = String.raw`(?=\s*(?:[.,;:!?)]|$)|\s+(?:back|for|on|in|you|white|black|retreating)\b)`;

/** What a piece-winning compound may describe: "a queen-winning check". */
const TACTIC = String.raw`(?:check|fork|move|threat|trick)\b`;

/**
 * Text that says who is better: "Better endgame", "Black equalizes", "You keep an edge",
 * "Clearly winning". It fails closed: an edge is board talk only where a piece stands or goes
 * ("Knight trapped on an edge"), and winning or losing only when it takes something and the
 * next word is one `AFTER_TAKEN` allows ("Winning the queen", "losing time retreating"), or when
 * it joins the piece it takes to a `TACTIC` ("a queen-winning check"). The few wordings allowed
 * are the ones generated notes use; any other costs the model a retry, while a verdict let
 * through would ship in a lesson.
 */
const WHO_IS_BETTER = new RegExp(
  [
    String.raw`\b(?:equal(?:ity|i[sz](?:e|es|ed|ing))?|better|worse|advantage(?:ous)?)\b`,
    String.raw`(?<!${PLACE})\bedge\b`,
    String.raw`(?<!\b${PIECE}-)\b(?:winning|losing)\b(?!\s+${TAKEN}${AFTER_TAKEN})`,
    String.raw`\b${PIECE}-(?:winning|losing)\b(?!\s+${TACTIC})`,
  ].join('|'),
  'i',
);

/**
 * What is wrong with a generated note's text (`Note.generated`), or undefined: what is wrong
 * with any note's (`guideTextProblem`), or saying who is better, which no guide stands behind.
 */
export const generatedTextProblem = (text: string) =>
  guideTextProblem(text) ?? whoIsBetterProblem(text);

/** Why `text` says who is better, or undefined. */
const whoIsBetterProblem = (text: string) =>
  WHO_IS_BETTER.test(text) ? 'says who is better' : undefined;

/**
 * What is wrong with a set-up's name (`SetupMeasure.name`), or undefined:
 * empty, too long, pointing to the study, naming a move in notation (a
 * square alone, "f2", is no move), or saying who is better.
 */
export function setupNameProblem(name: string): string | undefined {
  const length = lengthProblem(name, MAX_SETUP_NAME_WORDS);
  if (length) return length;
  if ([...name.matchAll(MOVE)].some(([move]) => !/^[a-h][1-8]$/.test(move)))
    return 'names a move in notation';
  if (pointsToStudy(name)) return 'points to the study it came from';
  return whoIsBetterProblem(name);
}

/**
 * The idea types a generated note (`Note.generated`) may draw: what a move
 * does now, never a judgment, since no guide stands behind it.
 */
export const GENERATED_IDEAS = [
  'purpose',
  'pressure',
  'plan',
  'threat',
  'structure',
  'imbalance',
] as const;

/**
 * Why `threat` in `pos` is no real threat, or undefined when it is: its move
 * mates, takes an undefended piece, or takes a piece worth at least two
 * points more than the piece taking it. Held only against generated notes;
 * a guide may call a smaller threat one.
 */
function emptyThreat(threat: Threat, pos: Chess): string | undefined {
  const threatening = withTurn(pos, threat.side);
  const move = parseUci(threat.move) as NormalMove;
  const mover = threatening.board.get(move.from)!;
  const taken = takenRole(threatening, move);
  const after = threatening.clone();
  after.play(move);
  if (after.isCheckmate()) return undefined;
  if (!taken) return 'takes nothing and does not mate';
  if (bearing(after, after.turn, move.to).isEmpty()) return undefined;
  return pieceWorth(taken) - pieceWorth(mover.role) >= 2
    ? undefined
    : 'takes a defended piece and wins nothing';
}

/**
 * What a generated note (`Note.generated`) may not draw that a guide's may,
 * or undefined, worded to follow the idea's type ("threat takes nothing...").
 */
export function generatedIdeaProblem(idea: Idea, pos: Chess): string | undefined {
  if (!(GENERATED_IDEAS as readonly string[]).includes(idea.type))
    return 'is a type no generated note draws';
  return idea.type === 'threat' ? emptyThreat(idea, pos) : undefined;
}

function checkNotes(
  lesson: Lesson,
  notes: readonly Note[] | undefined,
  pos: Chess,
  path: string,
  report: Report,
) {
  notes?.forEach((note, i) => checkNote(lesson, note, pos, `${path}[${i}]`, report));
}

function checkNote(lesson: Lesson, note: Note, pos: Chess, path: string, report: Report) {
  const wording = noteTextProblem(note);
  if (wording) report(`${path}.text`, wording);
  if (note.generated && note.original !== undefined)
    report(`${path}.original`, 'is on a generated note, which no guide wrote');
  // An empty model (or null in the JSON) credits nobody, like none at all.
  if (note.model) checkWriter({ model: note.model, effort: note.effort }, path, report);
  else {
    if (note.generated)
      report(`${path}.model`, 'is missing on a generated note, so the app could not credit it');
    if (note.effort !== undefined) report(`${path}.effort`, 'is on a note no model wrote');
  }
  if (note.watch) {
    const { video, at } = note.watch;
    if (!lesson.sources.some((source) => source.video && source.url === video))
      report(`${path}.watch.video`, `${video} is not one of the lesson's videos`);
    if (!isCount(at)) report(`${path}.watch.at`, `${at} is not a whole number of seconds`);
  }
  note.ideas?.forEach((idea, j) => {
    const problem =
      checkIdea(idea, pos) ??
      (note.generated ? generatedIdeaProblem(idea, pos) : undefined) ??
      (idea.type === 'mistake' ? unmarked(lesson, positionKey(pos), idea.move) : undefined);
    if (problem) report(`${path}.ideas[${j}]`, `${idea.type}: ${problem}`);
  });
}

/** Why a note can't name `uci` at `key` as a mistake: the guide lists no marked move there. */
const unmarked = (lesson: Lesson, key: string, uci: Uci) =>
  guideMove(lesson, key, uci)?.mistake
    ? undefined
    : 'names a move the guide does not mark as a mistake here';

// ---------------------------------------------------------------- helpers

class Rejection extends Error {}

function fail(message: string): never {
  throw new Rejection(message);
}

function square(name: string): Square {
  return parseSquare(name) ?? fail(`${name} is not a square`);
}

function oneOf(values: readonly string[], value: string, what: string): void {
  const problem = notOneOf(values, value);
  if (problem) fail(`${what} ${problem}`);
}

/** Why `value` is none of `values`, or undefined when it is one. */
function notOneOf(values: readonly string[], value: string): string | undefined {
  return values.includes(value) ? undefined : `${value} is not one of ${values.join(', ')}`;
}

/** `uci` as a legal move in `pos`, written as lesson files write it. */
function legalMove(pos: Chess, uci: string): NormalMove {
  const recorded = recordedMove(pos, uci);
  if (recorded === undefined) fail(`${uci} is not legal for ${pos.turn} here`);
  if (recorded !== uci) fail(`write castling ${uci} as the king's two-square move (${recorded})`);
  return parseUci(uci) as NormalMove; // recordedMove refuses drops
}

/** A copy of `pos` after the legal moves `ucis`. */
function played(pos: Chess, ucis: readonly string[]): Chess {
  const after = pos.clone();
  for (const uci of ucis) after.play(legalMove(after, uci));
  return after;
}

function pieceAt(board: Board, at: string, what: string): Piece {
  return board.get(square(at)) ?? fail(`${what} ${at} is empty`);
}

/**
 * `color`'s pieces bearing on `target`: those attacking it, and those lined
 * up behind them on the same line (a battery).
 */
function bearing(pos: Chess, color: Color, target: Square): SquareSet {
  let found = SquareSet.empty();
  let occupied = pos.board.occupied;
  for (;;) {
    // kingAttackers works for any square, despite its name.
    const more = pos.kingAttackers(target, color, occupied).diff(found);
    if (more.isEmpty()) return found;
    found = found.union(more);
    occupied = occupied.diff(more);
  }
}

// ---------------------------------------------------------------- ideas

function checkPurpose(pos: Chess, idea: Purpose) {
  oneOf(RELATIONS, idea.relation, 'relation');
  if (idea.targets.length === 0) fail('needs a target');
  const { board } = pos;
  const from = square(idea.from);
  const piece = pieceAt(board, idea.from, 'from');
  const reach = attacks(piece, from, board.occupied);
  const name = `the ${piece.role} on ${idea.from}`;
  for (const at of idea.targets) {
    const target = square(at);
    const there = board.get(target);
    const enemy = there !== undefined && there.color !== piece.color;
    const hits = reach.has(target);
    switch (idea.relation) {
      case 'attacks':
        if (!hits) fail(`${name} does not attack ${at}`);
        if (!enemy) fail(`no enemy piece on ${at} (use controls for a square)`);
        break;
      case 'defends':
        if (!hits) fail(`${name} does not reach ${at}`);
        if (there?.color !== piece.color) fail(`no friendly piece on ${at}`);
        break;
      case 'controls':
        if (!hits) fail(`${name} does not control ${at}`);
        break;
      case 'checks':
        if (!(hits && enemy && there.role === 'king'))
          fail(`${name} does not check a king on ${at}`);
        break;
      case 'pins':
        if (!(hits && enemy && pins(board, from, target)))
          fail(`${name} does not pin the piece on ${at}`);
        break;
      case 'blocks':
        if (!blocks(board, from, target)) {
          fail(`${name} neither shields ${at} from an enemy line piece nor blockades a pawn there`);
        }
        break;
      case 'aims':
        if (!aims(piece, from, target, board)) fail(`${name} has no blocked line to ${at}`);
        break;
    }
  }
}

/** `from` is a line piece that pins the enemy piece on `target`, which it attacks. */
function pins(board: Board, from: Square, target: Square): boolean {
  const pinner = board.get(from)!;
  const pinned = board.get(target)!;
  // The next piece past the target on the pinner's line.
  const next = attacks(pinner, target, board.occupied)
    .intersect(ray(from, target))
    .intersect(board.occupied);
  const beyond = next.without(from).singleSquare();
  const back = beyond === undefined ? undefined : board.get(beyond);
  return (
    board.sliders().has(from) &&
    back?.color === pinned.color &&
    // A king on the line is in check, not pinned.
    pinned.role !== 'king' &&
    pieceWorth(back.role) > VALUES[pinned.role]
  );
}

function blocks(board: Board, from: Square, target: Square): boolean {
  const blocker = board.get(from)!;
  const there = board.get(target);
  if (
    there?.role === 'pawn' &&
    there.color !== blocker.color &&
    stopSquare(there.color, target) === from
  ) {
    return true;
  }
  const without = board.occupied.without(from);
  for (const sq of board[opposite(blocker.color)].intersect(board.sliders())) {
    if (between(sq, target).has(from) && attacks(board.get(sq)!, sq, without).has(target))
      return true;
  }
  return false;
}

function aims(piece: Piece, from: Square, target: Square, board: Board): boolean {
  return (
    board.sliders().has(from) &&
    attacks(piece, from, SquareSet.empty()).has(target) &&
    between(from, target).intersects(board.occupied)
  );
}

function checkPressure(pos: Chess, idea: Pressure) {
  oneOf(COLORS, idea.side, 'side');
  const target = square(idea.target);
  const sameSet = (listed: readonly string[], actual: SquareSet, who: string) => {
    const set = listed.reduce((s, name) => s.with(square(name)), SquareSet.empty());
    if (set.size() !== listed.length || !set.equals(actual)) {
      fail(`${who} on ${idea.target} are ${[...actual].map(makeSquare).join(', ') || 'none'}`);
    }
  };
  const attackers = bearing(pos, idea.side, target);
  if (idea.attackers.length < 2) fail('needs at least two attackers');
  sameSet(idea.attackers, attackers, `${idea.side}'s pieces bearing`);
  sameSet(idea.defenders, bearing(pos, opposite(idea.side), target), 'the defenders');
}

/** The squares the `piece` on `from` can move to in one move of its own. */
function steps(board: Board, from: Square, piece: Piece): Square[] {
  if (piece.role === 'pawn') return pawnSteps(board, piece.color, from);
  return [...attacks(piece, from, board.occupied).diff(board[piece.color])];
}

/** The piece on `from` reaches `to` in at most `moves` moves, capturing only on `to`. */
function reaches(board: Board, from: Square, to: Square, moves: number): boolean {
  const piece = board.get(from)!;
  const rest = board.clone();
  rest.take(from);
  let frontier = [from];
  const seen = new Set(frontier);
  for (let i = 0; i < moves; i++) {
    const next: Square[] = [];
    for (const sq of frontier) {
      for (const step of steps(rest, sq, piece)) {
        if (step === to) return true;
        if (!rest.has(step) && !seen.has(step)) {
          seen.add(step);
          next.push(step);
        }
      }
    }
    frontier = next;
  }
  return false;
}

function checkPlan(pos: Chess, idea: Plan) {
  oneOf(COLORS, idea.side, 'side');
  if (idea.routes.length === 0) fail('needs a route');
  const plan = new PlanBoard(pos);
  const { board } = plan;
  // Where each route's piece stands now: a piece that moves again leaves its earlier end.
  const ends = new Set<Square>();
  idea.routes.forEach((route, i) => {
    const what = `route ${i + 1}`;
    const piece = pieceAt(board, route.from, `${what} from`);
    if (piece.color !== idea.side)
      fail(`${what}: the piece on ${route.from} is not ${idea.side}'s`);
    const moves = route.moves ?? 1;
    if (!Number.isInteger(moves) || moves < 1 || moves > 4) fail(`${what}: moves must be 1 to 4`);
    const from = square(route.from);
    const to = square(route.to);
    if (board.get(to)?.color === idea.side)
      fail(`${what}: ${route.to} holds ${idea.side}'s own piece`);
    if (!plan.castles(from, to) && !reaches(board, from, to, moves)) {
      fail(
        `${what}: the ${piece.role} on ${route.from} cannot reach ${route.to} in ${moves} move(s)`,
      );
    }
    plan.play(from, to);
    ends.delete(from);
    ends.add(to);
  });
  for (const goal of idea.goals ?? []) {
    const sq = square(goal);
    const covered = [...ends].some(
      (end) => end === sq || attacks(board.get(end)!, end, board.occupied).has(sq),
    );
    if (!covered) fail(`goal ${goal} is neither a route's end nor attacked from one`);
  }
}

function checkThreat(pos: Chess, idea: Threat) {
  oneOf(COLORS, idea.side, 'side');
  const threatening = withTurn(pos, idea.side);
  const move = legalMove(threatening, idea.move);
  if (threatening.board.getRole(move.to) === 'king') fail('the threat captures the king');
  if (idea.answer === undefined) return;
  if (pos.turn !== idea.side) legalMove(pos, idea.answer);
  else legalMove(played(threatening, [idea.move]), idea.answer);
}

/**
 * Why `verdict` is false of the trap `moves` plays from `pos`, which the side
 * to move falls into, or undefined when it holds: the moves are legal, and
 * `losesMaterial` costs that side at least two points or mates it.
 */
export function trapProblem(
  pos: Chess,
  moves: readonly Uci[],
  verdict: Exclude<Mistake['verdict'], undefined>,
): string | undefined {
  try {
    checkTrap(pos, moves, verdict);
    return undefined;
  } catch (error) {
    if (error instanceof Rejection) return error.message;
    throw error;
  }
}

function checkTrap(
  pos: Chess,
  moves: readonly Uci[],
  verdict: Exclude<Mistake['verdict'], undefined>,
) {
  if (moves.length === 0) fail('needs a move');
  const victim = pos.turn;
  const end = played(pos, moves);
  if (verdict !== 'losesMaterial') {
    oneOf(EVALUATIONS, verdict, 'verdict');
    return;
  }
  const lead = (p: Chess) => balance(p.board, victim);
  const mated = end.isCheckmate() && end.turn === victim;
  if (!mated && lead(end) - lead(pos) > -2) {
    fail(`${victim} does not lose material: balance goes ${lead(pos)} to ${lead(end)}`);
  }
}

function checkLine(pos: Chess, idea: Line) {
  if (idea.moves.length === 0) fail('needs a move');
  played(pos, idea.moves);
  oneOf(EVALUATIONS, idea.verdict, 'verdict');
}

function checkStructure(pos: Chess, idea: Structure) {
  oneOf(COLORS, idea.side, 'side');
  if (idea.features.length === 0) fail('needs a feature');
  for (const feature of idea.features) checkFeature(pos, idea.side, feature);
}

function checkFeature(pos: Chess, color: Color, feature: StructureFeature) {
  const { board } = pos;
  const ownPawn = (name: string) => {
    const sq = square(name);
    if (!board.pieces(color, 'pawn').has(sq)) fail(`no ${color} pawn on ${name}`);
    return sq;
  };
  const file = (name: string) => {
    oneOf(FILE_NAMES, name, 'file');
    return FILE_NAMES.indexOf(name as (typeof FILE_NAMES)[number]);
  };
  const count = (c: Color, name: string) => filePawnCount(board, c, file(name));
  const nonEmpty = <T>(list: readonly T[]) => {
    if (list.length === 0) fail(`${feature.kind} needs at least one entry`);
    return list;
  };
  switch (feature.kind) {
    case 'isolatedPawn':
    case 'backwardPawn':
    case 'passedPawn': {
      const test = { isolatedPawn: isIsolated, backwardPawn: isBackward, passedPawn: isPassed }[
        feature.kind
      ];
      for (const name of nonEmpty(feature.squares)) {
        if (!test(board, color, ownPawn(name)))
          fail(`the pawn on ${name} is not ${feature.kind.replace('Pawn', '')}`);
      }
      return;
    }
    case 'pawnChain':
      if (!isPawnChain(board, color, feature.squares.map(ownPawn))) {
        fail(`${feature.squares.join(', ')} are not a chain of ${color} pawns`);
      }
      return;
    case 'weakSquare':
      for (const name of nonEmpty(feature.squares)) {
        if (!isWeakSquare(board, color, square(name)))
          fail(`${name} is not a hole in ${color}'s camp`);
      }
      return;
    case 'outpost':
      for (const name of nonEmpty(feature.squares)) {
        if (!isOutpost(board, color, square(name))) fail(`${name} is not an outpost for ${color}`);
      }
      return;
    case 'doubledPawns':
    case 'openFile':
    case 'halfOpenFile': {
      const { holds, says } = FILE_RULES[feature.kind];
      for (const name of nonEmpty(feature.files)) {
        if (!holds(count(color, name), count(opposite(color), name))) fail(says(name, color));
      }
      return;
    }
    case 'pawnMajority': {
      const total = (c: Color) =>
        nonEmpty(feature.files).reduce((n, name) => n + count(c, name), 0);
      if (total(color) <= total(opposite(color)))
        fail(`${color} has no pawn majority on ${feature.files.join('')}`);
      return;
    }
    case 'pawnBreak': {
      const mover = withTurn(pos, color);
      const move = legalMove(mover, feature.move);
      if (mover.board.getRole(move.from) !== 'pawn') fail(`${feature.move} is not a pawn move`);
      // Contact: the break takes a pawn (en passant too), or stands attacking one (pawns attack mutually).
      const enemyPawns = (p: Chess) => p.board.pieces(opposite(color), 'pawn');
      const after = played(mover, [feature.move]);
      const contact =
        enemyPawns(after).size() < enemyPawns(mover).size() ||
        pawnAttacks(color, move.to).intersects(enemyPawns(after));
      if (!contact) fail(`${feature.move} makes no contact with an enemy pawn`);
      return;
    }
    default:
      fail(`unknown feature ${(feature as { kind: string }).kind}`);
  }
}

/** For each file feature: whether it holds given each side's pawns on the file, and why not. */
const FILE_RULES: Record<
  Exclude<FileFeature, 'pawnMajority'>,
  {
    readonly holds: (own: number, other: number) => boolean;
    readonly says: (file: string, color: Color) => string;
  }
> = {
  doubledPawns: {
    holds: (own) => own >= 2,
    says: (file, color) => `${color} has no doubled pawns on the ${file}-file`,
  },
  openFile: {
    holds: (own, other) => own === 0 && other === 0,
    says: (file) => `the ${file}-file is not open`,
  },
  halfOpenFile: {
    holds: (own, other) => own === 0 && other > 0,
    says: (file, color) => `the ${file}-file is not half-open for ${color}`,
  },
};

function checkImbalance(pos: Chess, idea: Imbalance) {
  oneOf(COLORS, idea.side, 'side');
  oneOf(IMBALANCE_KINDS, idea.kind, 'kind');
  const { board } = pos;
  const other = opposite(idea.side);
  const holds = {
    bishopPair: () => hasBishopPair(board, idea.side) && !hasBishopPair(board, other),
    material: () => points(board, idea.side) > points(board, other),
    space: () => spaceSquares(board, idea.side).size() > spaceSquares(board, other).size(),
  }[idea.kind]();
  if (!holds) fail(`${idea.side} does not have the ${idea.kind} advantage`);
}

function hasBishopPair(board: Board, color: Color): boolean {
  const bishops = board.pieces(color, 'bishop');
  return (
    bishops.intersects(SquareSet.lightSquares()) && bishops.intersects(SquareSet.darkSquares())
  );
}

const CHECKS: { [T in Idea['type']]: (pos: Chess, idea: Extract<Idea, { type: T }>) => void } = {
  purpose: checkPurpose,
  pressure: checkPressure,
  plan: checkPlan,
  threat: checkThreat,
  mistake: (pos, idea: MistakeIdea) => void legalMove(pos, idea.move),
  line: checkLine,
  structure: checkStructure,
  imbalance: checkImbalance,
  evaluation: (_pos, idea) => oneOf(EVALUATIONS, idea.value, 'evaluation'),
};

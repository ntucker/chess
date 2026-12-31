/**
 * What the lesson screen shows, from the facts (./view.ts), the mode and the
 * learner's switches: the only place that decides what is hidden.
 *
 * - Explore shows every note on the idea card. The board draws the
 *   candidates, and a note's ideas only when the learner points at it (but
 *   see "Arrows" below), since both would share the board's
 *   colors; a previewed move draws its own ideas, and where no candidates
 *   are listed every note's ideas are.
 *   Only a note about the position on the board can be pointed at, and
 *   Stockfish's best move shows only while nothing is previewed, pointed at
 *   or playing back. Where neither the guide nor a person played against
 *   has a move (`isPastMoves`), Stockfish's top three are listed in the
 *   candidates' place, and preview and play as they do; the resting board
 *   marks only the first, as the best move, with no arrows for the other
 *   two. Where either has one, on the opponent's turn, Stockfish's best is
 *   listed after the candidates when it isn't one of them, so the learner
 *   can practice the strongest reply beside theirs (`listedEngineMoves`).
 * - Practice hides every hint while it is the learner's turn: no candidates,
 *   previews, best move or top moves, and of the notes only those of the move
 *   just played, and a trap's warning while traps are shown. What names the
 *   learner's answer to the other side's mistake, or the moves after it,
 *   waits while they still have one to play (`learnerMoveAhead`): the notes
 *   on that mistake (`heldNote`), which then show with the answer
 *   (`mistakeNotes`), and the card of the other side's trap (`trapWaits`).
 *   Any other note that names or draws a move the learner plays next waits
 *   too, on either turn (`waits`), until none of its moves is next; then it
 *   shows after the card's own notes, led by the move it was on, through the
 *   learner's next turn, if that is soon enough to read as news
 *   (`freedNotes`, `freedAt`). Off the guide nothing is next, so all show.
 *   Right after the learner's move the card shows what it was for: the
 *   move's notes, then those of the position it was played in, which can't
 *   be pointed at. On the opponent's turn it shows the opponent's
 *   candidates, and their previews, only with auto play off, since the
 *   learner has to pick one; with auto play the opponent just plays. Stockfish's moves stay hidden,
 *   and so do an opened guide's trap steps (`listsOpportunities`).
 *   Where the moves pick the opening (`picking`: the start, and the moves
 *   lessons share), nobody replies, so their candidates and previews show
 *   in every mode.
 * - "Arrows" off keeps the candidates' arrows and the analysis's marks
 *   (`engineMarksShown`: Stockfish's best, the reply that punishes the move
 *   just played, and that move's label) off the resting board in Explore, so
 *   the next moves show only once the learner points at a row or drags a
 *   piece; the list still shows them. The board draws the ideas of the move
 *   just played in their place.
 *   Practice ignores it (`movesSwitchApplies`) and draws the arrows of the
 *   few choices it lists (the opening's pick, the opponent's reply with auto
 *   play off).
 * - Traps: with "show traps" on, a trap's sequence is drawn before the
 *   learner commits, beside the candidates; off, it isn't. A trap fallen
 *   into is shown either way, and plays back, through the trap's moves and
 *   the learner's turn after them; a move off its sequence, by either side,
 *   ends it at once. With traps hidden, no note that holds a trap shows in
 *   Practice, on any turn.
 * - A cue (src/lesson/cue.ts: the other side's marked mistake) hides
 *   nothing and tests nothing of its own: the mode does. Explore tells its
 *   three acts beside every hint, from the cue along the line's moves the
 *   game plays (`cueActs`). In Practice the cue is an ordinary learner
 *   turn, named by nothing before the move; after it, the cue shows found
 *   or missed (`Guidance.opportunity`), as a trap fallen into shows its
 *   card, and once found, a payoff move missed (`missedPayoff`). Where
 *   either shows, the mistake's trap shows its note with it rather than on
 *   its own card (`trapIn`). In Explore the cue's card opens
 *   its set-up's guide, unless an opened guide's tree already holds it
 *   (`cueGuide` in ./opportunityGuide.ts).
 * - While a note's idea plays back, the board is the playback's: nothing else
 *   is drawn, and the preview it started from stays.
 * - While a piece is dragged, or selected by a click, the board draws only
 *   its candidates, rare ones and Stockfish's top moves too. A drag draws
 *   them wherever the piece is over, so dragging across the board moves
 *   nothing else on it; the idea card shows the move under it. A click hides
 *   the resting best-move mark the same way, until the piece is unselected.
 * - After a mistake or blunder of the learner's side, the reply that punishes
 *   it (`refutation` in src/analysis/quality.ts) is marked while nothing is
 *   previewed, pointed at, picked up or playing back, in Explore with
 *   "Arrows" on (`engineMarksShown`).
 *   Never on the learner's turn: there it would be their own best move,
 *   which `best` marks. Where a candidate's arrow already draws the same
 *   move, that arrow stays and matches its list row. Its being a rare reply
 *   doesn't hide it: it still punishes.
 * - Wherever the board shows a mistake whose punishing move is known, it
 *   marks the pieces that trap needs (`markedTrap`), in Explore with
 *   "Arrows" on: at rest, for a candidate previewed or dragged (the lesson's
 *   or Stockfish's answer), and for a trap note pointed at or playing back,
 *   wherever its pieces stand, on the learner's turn too (unlike the
 *   refutation's arrow). An opportunity row marks its own trap in place of
 *   its set-up's labels, under the same switches (`trapsMarked`).
 *   Practice marks a trap only once the learner has answered its mistake,
 *   found or missed, at rest (`answeredTrap`): a confirmation, or the hint
 *   after a miss. The exception is a trap note the learner plays back: the
 *   playback shows its answer anyway, so its pieces are marked as in
 *   Explore, with no "Arrows" switch to turn them off.
 * - The label of the move just played (best, mistake...) is badged on its
 *   piece only in Explore with "Arrows" on too. Like the refutation, it
 *   judges the move, and Practice keeps judgments off the board: the
 *   scoresheet and review show them.
 * - In Explore, each guide candidate and opportunity row (`stepRows`)
 *   carries Stockfish's verdict on it (`Guidance.verdicts`), the book move
 *   too and the moves that pick the opening, so the learner can tell a
 *   popular move from a good one. Practice keeps it hidden like every engine hint.
 * - Rare candidates (`Candidate.rare`) are left off the list, which shows
 *   them only when asked, and off the board's arrows; Stockfish's best isn't
 *   tagged on one either. Only a preview of one, or dragging its piece,
 *   draws it. A reviewed game's move (`played`) is listed even where rare.
 * - In Explore, the list says what each move does for the opportunities,
 *   on either side's turn: an opened guide's trap steps, and away from the
 *   moves that pick the opening (`listsOtherSteps`), the way to it and to
 *   every other (the lesson's, saved and found): leads to a trap, sets it,
 *   is its mistake, or punishes it. Such a move nothing else lists gets a
 *   row of its own after them (`stepRows`), judged like the guide's, whose
 *   arrow shows only when it is previewed or its piece picked up.
 * - What the other side's guides say (`LessonView.facing`) shows in Explore
 *   only (`showsFacing`), after the learner's own guides' and under a name that says
 *   whose it is: their notes, their moves that nothing else lists
 *   (`facingRows`), drawn only when previewed or picked up, and what they say
 *   of the moves listed.
 * - An opportunity row previewed, a list row's set-up (`SetupPreview`) or a
 *   guide row's line (`GuideRowPreview`), shows its own position, so the
 *   board draws nothing of the game's: no candidates, ideas or analysis
 *   marks, only the row's moves. The idea card keeps the game's notes, none
 *   of them pointable.
 *
 * guidance stays in lesson terms; lessonDrawings (./drawings.ts) turns it
 * into board shapes, and says which ideas draw nothing (`drawsOnBoard`).
 */
import { type EngineVerdict, isMistake, type MoveQuality } from '@/analysis/quality';
import { lastStep, parsePositionKey } from '@/game/replay';
import type {
  AnalysisSearch,
  MovesSearch,
  PositionSearch,
  SearchState,
} from '@/resources/analysis';
import type { Settings } from '@/settings/settings';

import { cached } from './cache';
import { type Acts, followedTo, payoffAt, type ReachedCue } from './cue';
import { drawsOnBoard } from './drawings';
import type { PositionKey, Uci } from './lesson';
import type { BoardIdea, BoardNote } from './mistakes';
import { isCountedMistake, isWayToTrap, type TrapStep } from './opportunityGuide';
import {
  type Candidate,
  mainCandidate,
  moveCandidates,
  neverPlayed,
  underHeadings,
  unlistedCandidates,
} from './select';
import type { MarkedTrap } from './trapMarks';
import {
  type GiveawayNote,
  isPositionNote,
  type LandedTrap,
  type LessonView,
  type Preview,
  previewedCandidate,
  previewedOpportunity,
  type ShownNote,
  shownKey,
  slidCandidate,
} from './view';

/** The lesson's modes: Explore shows the guide, Practice tests it. */
export const LESSON_MODES = ['explore', 'practice'] as const;
export type LessonMode = (typeof LESSON_MODES)[number];

/** The learner's switches on the lesson screen. */
export type LessonSwitches = Pick<Settings, 'auto' | 'showMoves' | 'showTraps'>;

/** Stockfish's view of the shown position, as far as it has arrived. */
export interface EngineView {
  /** Its first line's move: the best. */
  readonly best?: Uci;
  /**
   * The rows the list shows: `listedEngineMoves` of its top three. The
   * caller lists them, as it builds `stepRows`, because its previews and
   * step rows need them before guidance runs.
   */
  readonly top?: readonly Candidate[];
  /** Its search has finished, so `best` won't change. */
  readonly final?: boolean;
  /** Its verdict on each guide candidate it has judged, by move (`engineVerdict`). */
  readonly verdicts?: ReadonlyMap<Uci, EngineVerdict>;
}

export interface GuidanceInput {
  readonly view: LessonView;
  readonly mode: LessonMode;
  readonly switches: LessonSwitches;
  /**
   * The line is among the moves the lessons share, where its moves pick the
   * opening (`PathStep.picking` in ./openings.ts): the start, at least.
   */
  readonly picking: boolean;
  /** The move the learner's pointer previews (`preview` in ./view.ts). */
  readonly preview?: Preview;
  /**
   * The square of the piece the learner holds: dragged, or selected by a
   * click. The board draws that piece's own moves, and no resting best-move mark.
   */
  readonly lifted?: Candidate['from'];
  /** The note the learner points at on the idea card. */
  readonly pointed?: BoardNote;
  /** The note whose idea plays back on the board. */
  readonly playing?: BoardNote;
  readonly engine?: EngineView;
  /**
   * The reply that punishes the move into the shown position, if one clearly
   * does, whoever played it.
   */
  readonly refutation?: Uci;
  /** The label of the move into the shown position, once it's judged. */
  readonly quality?: MoveQuality;
  /** What moves at the position do for the opportunities, where the list shows them. */
  readonly steps?: ReadonlyMap<Uci, TrapStep>;
  /** The rows of those moves nothing else lists (`stepRows`). */
  readonly stepRows?: readonly Candidate[];
  /** The rows of the other side's guides' moves nothing else lists (`facingRows`). */
  readonly facingRows?: readonly Candidate[];
  /**
   * The move a reviewed game played at the position: its row lists with the
   * common ones even where rare, so it shows while the rarer rows stay hidden.
   */
  readonly played?: Uci;
}

/** An idea to draw, and the position it is checked in. */
export interface ShownIdea {
  readonly idea: BoardIdea;
  readonly at: PositionKey;
}

/** The ideas that play back: a plan's routes, a line's or trap's moves. */
export type PlayedBack = Extract<BoardIdea, { type: 'plan' | 'line' | 'trap' }>;

/** An idea shown that plays back. */
export type ShownPlayback = ShownIdea & { readonly idea: PlayedBack };

export interface Guidance {
  /** The candidate list. */
  readonly candidates: readonly Candidate[];
  /** The rare candidates the list shows only when asked: all but the move `played`. */
  readonly rare: readonly Candidate[];
  /** The candidate to look at first (`mainCandidate`), drawn and listed as the main one. */
  readonly main?: Candidate;
  readonly preview?: Preview;
  /**
   * The idea card's notes: the preview's while a move is previewed. In
   * Practice the last may be from earlier cards (`freedNotes`).
   */
  readonly notes: readonly ShownNote[];
  /**
   * Of those notes, the ones the learner can point at: those about the
   * position on the board (`shownKey`) whose ideas draw.
   */
  readonly pointable: readonly BoardNote[];
  /** The ideas of those notes the switches allow: what can be drawn or played back. */
  readonly ideas: readonly ShownIdea[];
  /** Of `ideas`, those the board draws now; of several plans on one position, only the first. */
  readonly drawn: readonly ShownIdea[];
  /** The candidates whose arrows the board draws now. */
  readonly drawnCandidates: readonly Candidate[];
  /** The ideas that can play back: those of `ideas` that play back, and a trap fallen into. */
  readonly playable: readonly ShownPlayback[];
  /** The idea playing back, once its note's playback has started. */
  readonly playing?: ShownPlayback;
  /**
   * The note pointed at whose ideas the board draws: one of `pointable`, and
   * none while an idea plays back.
   */
  readonly pointed?: BoardNote;
  /**
   * Stockfish's best move to mark, in Explore with "Arrows" on, while nothing
   * is previewed, pointed at or playing back, when `tagsBest` says so, and
   * not where a refutation shows: it is that move. Where `top` lists
   * Stockfish's top moves it is the first: both come from one analysis.
   */
  readonly best?: Uci;
  /** Stockfish's rows the list shows (`listedEngineMoves`). */
  readonly top: readonly Candidate[];
  /** What each listed move does for the opportunities (`TrapStep`), where the list shows them. */
  readonly steps?: ReadonlyMap<Uci, TrapStep>;
  /**
   * The rows of moves that serve the opportunities which neither the guide nor
   * Stockfish's rows list (`stepRows`), after them; the board draws none at rest.
   */
  readonly stepRows: readonly Candidate[];
  /** The rows of the other side's guides' moves nothing else lists, after all the others; the board draws none at rest. */
  readonly facingRows: readonly Candidate[];
  /**
   * Stockfish's verdict on each candidate, by move, where the list shows
   * verdicts and each row's change in pawns: in Explore. A candidate missing
   * from it is still being judged. Undefined elsewhere.
   */
  readonly verdicts?: ReadonlyMap<Uci, EngineVerdict>;
  /**
   * The moves the list and the board point out as opportunities (a red
   * dot, and the cost from `verdicts`), in Explore: the other side's marked
   * mistakes, away from the moves that pick the opening, and the mistakes
   * `steps` count (`isCountedMistake`). Empty elsewhere.
   */
  readonly opportunities: ReadonlySet<Uci>;
  /**
   * The reply that punishes the move just played, where the board marks it:
   * in Explore with "Arrows" on, where no candidate's arrow draws it already.
   */
  readonly refutation?: Uci;
  /** The label of the move just played, where the board badges it: in Explore with "Arrows" on. */
  readonly quality?: MoveQuality;
  /** A trap the line fell into, while it shows (see `trapShown`). */
  readonly trap?: LandedTrap;
  /**
   * Whether Explore marks the pieces traps need: `markedTrap`'s, and an
   * opportunity row's own. Only in Explore with "Arrows" on; Practice's mark
   * (`answeredTrap`) doesn't ask it.
   */
  readonly trapsMarked: boolean;
  /**
   * The trap whose pieces the board marks, besides an opportunity row's own:
   * Explore's (`markedTrap`); in Practice the one just answered (`answeredTrap`),
   * or a trap note's playing back, as Explore marks it.
   */
  readonly markedTrap?: MarkedTrap;
  /**
   * Where `trap`'s note shows: on its own card, or with the cue that teaches
   * it (`acts` or `opportunity`).
   */
  readonly trapIn?: 'card' | 'cue';
  /** The acts of the cue the board is in, in Explore (`cueActs`). */
  readonly acts?: Acts;
  /**
   * In Practice, the cue the learner just answered, found or missed
   * (`ReachedCue.found`), while it shows as news of that move (`answerShown`).
   */
  readonly opportunity?: ReachedCue;
  /**
   * `opportunity`'s payoff move the learner missed (`ReachedCue.missedPayoff`), and
   * the position it was to be played in, once the board shows the miss.
   */
  readonly missedPayoff?: { readonly key: PositionKey; readonly uci: Uci };
  /**
   * The notes on `opportunity`'s mistake, once the learner has no move of its
   * line left to play: some waited for the answer (`heldNote`). A trap's
   * warning among them shows only with traps shown.
   */
  readonly mistakeNotes: readonly ShownNote[];
  /** The line has reached a guide line's end, and the headline tells it (see `newsShown`). */
  readonly lineEnded: boolean;
}

const NO_VERDICTS: ReadonlyMap<Uci, EngineVerdict> = new Map();
const NO_OPPORTUNITIES: ReadonlySet<Uci> = new Set();
const NO_ROWS: readonly Candidate[] = [];

/** Whether "Arrows" changes anything in `mode`: only in Explore. */
export const movesSwitchApplies = (mode: LessonMode) => mode === 'explore';

/**
 * Whether the lesson's opportunities show, their list and an opened guide's
 * trap steps on the candidates: in Explore, which reveals, since each names
 * a mistake or an answer Practice tests the learner on.
 */
export const listsOpportunities = (mode: LessonMode) => mode === 'explore';

/**
 * What the opportunities panel shows: in Explore the list and an opened
 * guide's whole tree (`'all'`); in Practice, where the opened guide has a
 * walk (`guideWalk`), only the replies a run passes with their marks
 * (`'branches'`), since the tree holds the answers Practice tests; else none.
 */
export const opportunitiesShown = (mode: LessonMode, walked: boolean) =>
  listsOpportunities(mode) ? 'all' : walked ? 'branches' : undefined;

/**
 * Whether the candidate list shows the steps (`TrapStep`) of the
 * opportunities besides an opened guide's trap, which shows wherever it lists
 * opportunities (`listsOpportunities`): away from the moves that pick the
 * opening, whose rows are openings; in Explore only, since each names a
 * mistake or an answer Practice tests the learner on.
 */
export const listsOtherSteps = (mode: LessonMode, picking: boolean) =>
  listsOpportunities(mode) && !picking;

/**
 * `steps` at `key` without what names an answer the learner is still to find,
 * at one of the `withheld` positions: a move that leads straight to one says
 * nothing yet ("Then Nxe4!"), and no trap's odds name a move of the
 * learner's, wherever they are counted from, since one answer often serves
 * positions a move apart. The same map while nothing is withheld.
 */
export function withoutAnswersAt(
  key: PositionKey,
  steps: ReadonlyMap<Uci, TrapStep>,
  withheld: ReadonlySet<PositionKey>,
): ReadonlyMap<Uci, TrapStep> {
  if (!withheld.size || !steps.size) return steps;
  const told = new Map(steps);
  for (const { move, next } of moveCandidates(key, [...steps.keys()])) {
    const step = steps.get(move.uci)!;
    if (withheld.has(next)) told.delete(move.uci);
    else if (isWayToTrap(step) && step.odds) {
      const { chance, once, traps } = step.odds;
      told.set(move.uci, { ...step, odds: { chance, once, traps, branches: [], more: 0 } });
    }
  }
  return told;
}

/**
 * Rows for the moves of `steps` at `key` that `listed` (the guide's
 * candidates, rare ones too, and Stockfish's rows the list shows) lacks, so
 * a move that serves an opportunity is always listed, in `steps`' order.
 * They carry no share of their own: `rowShares` gives them the one asked for
 * live (`useLichessShares`), and until then a set-up's reply the one its guide
 * has, where that compares with the list's others.
 * Example: past the Stafford's guide, a found set-up's entering move that
 * isn't among Stockfish's top three.
 */
export const stepRows = (
  key: PositionKey,
  steps: ReadonlyMap<Uci, TrapStep>,
  listed: readonly Candidate[],
): Candidate[] => unlistedCandidates(key, steps.keys(), listed);

/**
 * Whether what the other side's guides say shows (`LessonView.facing`): in Explore only, since they
 * name the answers to what Practice tests the learner on, and the opponent plays none of it.
 */
export const showsFacing = (mode: LessonMode) => mode === 'explore';

/**
 * Whether Stockfish's moves and its verdicts show, on the list or the board:
 * in Explore only, since each can name the answer Practice tests the learner
 * on. So in Practice the lesson searches nothing for them.
 */
export const showsStockfish = (mode: LessonMode) => mode === 'explore';

/**
 * Whether Stockfish's moves are what there is to follow: past the guide's
 * moves, and where nothing tells what a person played against plays: neither
 * their games, nor a guess, nor the Maia that plays on, or not yet.
 */
const isPastMoves = ({ place, theirs, candidates }: LessonView) =>
  place !== 'inside' && !(theirs && candidates.length);

/** Whether Stockfish's top moves are listed: past the moves to follow (`isPastMoves`), where they show (`showsStockfish`). */
const listsTopMoves = (view: LessonView, mode: LessonMode) =>
  showsStockfish(mode) && isPastMoves(view);

/**
 * The rows of a list that Stockfish judges, and the move pointed at or
 * dragged. The lesson's list has Stockfish's rows too, which the review shows
 * on a card of their own.
 */
export type JudgedList = Pick<
  Guidance,
  'candidates' | 'stepRows' | 'facingRows' | 'rare' | 'verdicts'
> &
  Partial<Pick<Guidance, 'top'>> & { readonly pointedMove?: Uci };

/** The lesson's list as `verdictSearch` judges it: the move pointed at is its preview's. */
export const judgedList = (shown: Guidance): JudgedList => ({
  ...shown,
  pointedMove: previewedCandidate(shown.preview)?.move.uci,
});

/**
 * The search `shown`'s verdicts need next, at the position after `line`. It
 * waits until the board's own searches are done (`ready`: its analysis
 * final, its move labelled or that label's search given up), since the engine
 * runs the newest search asked for. First `searches` (`useRowVerdicts`), each
 * of which gives every row it covers an early verdict, where the list shows
 * one of them: every row's score comes before one row's settles, so these
 * run even before a search of where a row leads that has already started.
 * Then where one row leads (`rowSearch`), which settles its verdict.
 */
export function verdictSearch(
  shown: JudgedList,
  {
    line,
    searches,
    rareShown,
    ready,
    stateOf,
  }: {
    readonly line: readonly Uci[];
    readonly searches: readonly MovesSearch[];
    readonly rareShown: boolean;
    readonly ready: boolean | undefined;
    readonly stateOf: (search: AnalysisSearch, line: readonly Uci[]) => SearchState;
  },
): PositionSearch | undefined {
  if (!ready || !shown.verdicts) return undefined;
  const listed = listedMoves(shown, rareShown);
  const unfinished = searches.find((search) => {
    if (!search.only.some((uci) => listed.includes(uci))) return false;
    const state = stateOf(search, line);
    return state === 'none' || state === 'started';
  });
  if (unfinished) return { search: unfinished, line };
  const after = (uci: Uci) => [...line, uci];
  const row = rowSearch(shown, listed, (uci) => stateOf('stockfish', after(uci)));
  return row === undefined ? undefined : { search: 'stockfish', line: after(row) };
}

/** The moves of the rows `shown` lists, the rare ones only while shown. */
const listedMoves = (shown: JudgedList, rareShown: boolean) =>
  [
    ...shown.candidates,
    ...shown.stepRows,
    ...(shown.top ?? []),
    ...(rareShown ? shown.rare : []),
    ...shown.facingRows,
  ].map(({ move }) => move.uci);

/**
 * The row of `shown` to search where it leads next: one Stockfish rates, `listed` or
 * pointed at or dragged, whose verdict is missing or `provisional`, or is a mistake
 * without the reply that punishes it (its `refutation`). The other side's guides' rows
 * keep their early verdict (`verdictSearch`) until pointed at, since a search for each is
 * more work than the rest of the list. One search at a time: a search already started runs
 * on, so pointing at row after row doesn't keep restarting them; then the row pointed at,
 * even one whose search gave up (pointing tries it again); then the first not searched.
 */
function rowSearch(
  shown: JudgedList,
  listed: readonly Uci[],
  searchOf: (uci: Uci) => SearchState,
): Uci | undefined {
  const { verdicts = NO_VERDICTS } = shown;
  // Stockfish rates the guide's rows and the opportunities', whose verdict
  // may still be coming, and its own rows, judged from the board's analysis.
  const guideRows = new Set(
    [...shown.candidates, ...shown.stepRows, ...shown.rare, ...shown.facingRows].map(
      ({ move }) => move.uci,
    ),
  );
  const rated = (uci: Uci) => guideRows.has(uci) || verdicts.has(uci);
  // A `provisional` verdict counts as unjudged, so where the move leads is
  // searched; a mistake judged from the board's analysis searches on for the
  // reply that punishes it.
  const settled = (uci: Uci) => {
    const verdict = verdicts.get(uci);
    return (
      verdict &&
      !verdict.provisional &&
      (verdict.refutation !== undefined || !isMistake(verdict.quality))
    );
  };
  // A move pointed at or dragged searches even off the list, as a rare one the list hides.
  const pointed = shown.pointedMove;
  const early = new Set(shown.facingRows.map(({ move }) => move.uci));
  const settling = listed.filter((uci) => !early.has(uci) || searchOf(uci) === 'started');
  const waiting = [...settling, ...(pointed ? [pointed] : [])].filter(
    (uci) => rated(uci) && !settled(uci) && searchOf(uci) !== 'final',
  );
  return (
    waiting.find((uci) => searchOf(uci) === 'started') ??
    waiting.find((uci) => uci === pointed) ??
    waiting.find((uci) => searchOf(uci) === 'none')
  );
}

/**
 * Whether Stockfish's best move `uci` is tagged as the best: past the moves
 * to follow (`isPastMoves`) as soon as it arrives; else, where the candidates
 * are what is highlighted, only when it isn't one of them (rare ones included, `isMarked`), and only
 * once its search is final: in about a quarter of lesson positions an earlier
 * depth names a move outside the guide that the final one doesn't.
 */
const tagsBest = (view: LessonView, final: boolean | undefined, uci: Uci) =>
  isPastMoves(view) || (final === true && !isMarked(view, uci));

/**
 * Stockfish's rows the list shows (`EngineView.top`), from its top three, in
 * Explore: past the moves to follow all three, in the
 * candidates' place (`listsTopMoves`); else, on the opponent's turn, its
 * best after the candidates, when the board tags it (`tagsBest`) and no candidate's row is it. The
 * guide's reply often teaches a trick, so the learner can practice both it
 * and the strongest reply. Example: in the Urusov Gambit,
 * after 1.e4 e5 2.Bc4 Nf6 3.d4 exd4 4.Nf3, the guide lists only 4...Nxe4 and
 * Stockfish's 4...Bb4+ is listed after it. Where the moves pick the opening
 * the rows are openings, so none is added.
 */
export function listedEngineMoves(
  view: LessonView,
  mode: LessonMode,
  picking: boolean,
  top: readonly Candidate[],
  final: boolean | undefined,
): readonly Candidate[] {
  if (listsTopMoves(view, mode)) return top;
  const best = top.at(0);
  const listsBest =
    showsStockfish(mode) &&
    !picking &&
    !view.learnerToMove &&
    best !== undefined &&
    tagsBest(view, final, best.move.uci) &&
    !isCandidate(view, best.move.uci);
  return listsBest ? [best] : NO_ROWS;
}

/**
 * A list's rows, in order: the guide's (or Stockfish's), Stockfish's best
 * after them, the opportunities' moves nothing else lists, then the rare ones
 * while shown. Where the rows have headings, each comes with the others under its
 * own, those of the guide titled `home` before other guides' (`underHeadings`). The other side's
 * guides' come last, under theirs.
 */
export const shownRows = ({
  candidates,
  engineBest,
  stepRows,
  rare,
  rareShown,
  home,
  facingRows = NO_ROWS,
}: {
  readonly candidates: readonly Candidate[];
  readonly engineBest?: Candidate;
  readonly stepRows: readonly Candidate[];
  readonly rare: readonly Candidate[];
  readonly rareShown: boolean;
  /** The title of the guide the page is on. */
  readonly home?: string;
  readonly facingRows?: readonly Candidate[];
}) => [
  ...underHeadings(
    [...candidates, ...(engineBest ? [engineBest] : []), ...stepRows, ...(rareShown ? rare : [])],
    home,
  ),
  ...facingRows,
];

/**
 * Whether the opponent's replies are listed: in Explore, where the moves pick
 * the opening (a choice, not a quiz), and in Practice while the learner plays them.
 */
export const listsReplies = ({
  mode,
  picking,
  switches,
}: Pick<GuidanceInput, 'mode' | 'picking'> & {
  readonly switches: Pick<GuidanceInput['switches'], 'auto'>;
}) => mode === 'explore' || picking || !switches.auto;

export function guidance(input: GuidanceInput): Guidance {
  const {
    view,
    mode,
    switches,
    picking,
    preview: pointerPreview,
    lifted: pointerLifted,
    pointed,
    playing: playingNote,
    engine,
  } = input;
  const explore = mode === 'explore';
  const movesShown = switches.showMoves || !movesSwitchApplies(mode);
  const choices = view.learnerToMove ? explore || picking : listsReplies(input);
  // An opportunity row previews only where the opportunity list shows.
  const previewShown = previewedOpportunity(pointerPreview) ? listsOpportunities(mode) : choices;
  const preview = previewShown ? pointerPreview : undefined;
  const lifted = choices ? pointerLifted : undefined;
  // In Practice a previewed reply leads to the learner's move, so its notes
  // are kept as on the learner's turn, a marked mistake's held too
  // (`heldNote`). Explore shows every note.
  const heldMistake = !view.learnerToMove && !!previewedCandidate(preview)?.move.mistake;
  const notes =
    preview?.kind === 'candidate'
      ? preview.notes.filter(
          (shown) =>
            explore ||
            (beforeMove(shown, switches.showTraps) &&
              !waits(shown) &&
              !(heldMistake && heldNote(shown))),
        )
      : restingNotes(view, explore, switches);
  const allowed = (idea: BoardIdea) => !isLearnerTrap(idea) || switches.showTraps;
  const ideasOf = (from: readonly ShownNote[]) =>
    from.flatMap((shown) => noteIdeas(shown, allowed));
  const ideas = ideasOf(notes);
  const ownIdeas = ideasOf(notes.filter(({ lesson }) => !lesson.facing));
  const moveIdeas = new Set(
    notes.filter((shown) => !isPositionNote(shown)).flatMap(({ note }) => note.ideas ?? []),
  );
  const withRare = choices ? view.candidates : [];
  const listed = ({ rare, move }: Candidate) => !rare || move.uci === input.played;
  const candidates = withRare.filter(listed);
  const trap =
    view.trap && trapShown(view, view.trap) && (explore || !trapWaits(view, view.trap))
      ? view.trap
      : undefined;
  const playable = [
    ...ideas.filter(playsBack),
    ...(trap ? [{ idea: trap.trap, at: trap.note.after }] : []),
  ];
  const playing = playingNote && notePlayback(playable, playingNote);
  // A note with nothing to draw on the board's position leaves the board as it
  // is: a text note, or one about another position (the one a move was played in).
  const pointable = notes
    .filter(({ after }) => after === shownKey(view.key, preview))
    .filter(({ note }) => note.ideas?.some((idea) => drawsOnBoard(idea) && allowed(idea)))
    .map(({ note }) => note);
  const pointedNote = !playing && pointed && pointable.includes(pointed) ? pointed : undefined;
  const top = engine?.top ?? NO_ROWS;
  const added = input.stepRows ?? [];
  const facing = input.facingRows ?? [];
  const board = boardShown({
    candidates,
    liftable: [...withRare, ...top, ...added, ...facing],
    preview,
    lifted,
    ideas,
    ownIdeas,
    playing,
    pointed: pointedNote,
    showMoves: movesShown,
    moveIdeas,
  });
  // The board at rest: nothing previewed, picked up, pointed at or playing back.
  const resting = !preview && !lifted && !playing && !pointedNote;
  // What the analysis marks on the board: Stockfish's best move, the reply
  // that punishes the move just played, and that move's label.
  const engineMarksShown = showsStockfish(mode) && movesShown;
  // Only after a move of the learner's side: on their turn it would be their
  // own best move, which `best` marks (the trap's marks still show it,
  // `markedTrap`). It is Stockfish's best there (both read the shown
  // position's final analysis), so it is marked once: by a candidate's arrow
  // where one draws it (`tagsBest` hides the best there; not `isCandidate`, as
  // a rare candidate draws none), else by its own.
  const marking = engineMarksShown && resting;
  const refutation =
    marking &&
    !view.learnerToMove &&
    !board.candidates.some(({ move }) => move.uci === input.refutation)
      ? input.refutation
      : undefined;
  const best =
    marking && !refutation && engine?.best && tagsBest(view, engine.final, engine.best)
      ? engine.best
      : undefined;
  // Stockfish judges every Explore list's moves, and the board marks what punishes one
  // previewed or dragged.
  const verdicts = showsStockfish(mode) ? (engine?.verdicts ?? NO_VERDICTS) : undefined;

  const acts = cueActs(view, mode, picking);
  const opportunity =
    mode === 'practice' && !picking && view.cue && answerShown(view, view.cue)
      ? view.cue
      : undefined;
  const mistakeNotes =
    opportunity && !cueMoveAhead(view, opportunity)
      ? view.cueNotes.filter(trapsAllow(switches.showTraps))
      : [];
  // The cue's own mistake: the cue comes right after it.
  const shownCue = acts?.cue ?? opportunity;
  const withCue = trap !== undefined && shownCue?.ply === trap.ply + 1;
  const marked = engineMarksShown
    ? markedTrap({
        key: view.key,
        preview,
        steps: input.steps,
        verdicts,
        refutation: input.refutation,
        playing,
        pointed: pointedNote,
        playable,
        lessonTraps: lessonTrapsOf(view, allowed),
      })
    : undefined;
  return {
    candidates,
    rare: withRare.filter((row) => !listed(row)),
    main: mainCandidate(candidates),
    preview,
    notes,
    pointable,
    ideas,
    drawn: firstPlanOnly(board.drawn),
    drawnCandidates: board.candidates,
    playable,
    playing,
    pointed: pointedNote,
    best,
    top,
    steps: input.steps,
    stepRows: added,
    facingRows: facing,
    verdicts,
    opportunities: explore ? pointedOut(view, picking, input.steps) : NO_OPPORTUNITIES,
    refutation,
    quality: engineMarksShown ? input.quality : undefined,
    trap,
    trapsMarked: engineMarksShown,
    markedTrap: explore
      ? marked
      : playing
        ? ideaTrap(playing)
        : answeredTrap(view, opportunity, resting),
    trapIn: trap && (withCue ? 'cue' : 'card'),
    acts,
    opportunity,
    missedPayoff: opportunity && missedPayoff(view, opportunity),
    mistakeNotes,
    lineEnded: view.lineEnd !== undefined && newsShown(view, view.lineEnd),
  };
}

/** `Guidance.opportunities` in Explore: the mistakes the lesson marks, off the learner's turn (their own are traps, not opportunities), and those `steps` count. */
function pointedOut(
  view: LessonView,
  picking: boolean,
  steps: ReadonlyMap<Uci, TrapStep> | undefined,
): ReadonlySet<Uci> {
  const marked =
    picking || view.learnerToMove ? [] : view.candidates.filter(({ move }) => move.mistake);
  const counted = [...(steps ?? [])].filter(([, step]) => isCountedMistake(step));
  return new Set([...marked.map(({ move }) => move.uci), ...counted.map(([uci]) => uci)]);
}

/**
 * The trap whose pieces the board marks, in Explore with "Arrows" on, if any.
 * A note playing back marks the trap it plays (`ideaTrap`). Otherwise none
 * while an opportunity row is previewed: the board draws the row's own
 * (`rowTrap`). A note pointed at marks its own trap, and nothing else.
 *
 * At rest, with a piece picked up, or holding the move that punishes it, the
 * board marks the mistake just played: the learner's answer to it, else the
 * lesson's trap, else Stockfish's reply that punishes it (`refutation`); on
 * the learner's turn that is their own next move.
 *
 * Another candidate previewed or dragged marks its own mistake's trap: the
 * answer the lesson's opportunities give it (its `TrapStep`), else the
 * lesson's trap, else the one reply Stockfish finds punishes it (its
 * verdict's `refutation`), on either side. Example: in the Stafford after
 * 7...Qh4 8.Qf3?, the board marks ...Qxh2#'s king, knight and rook; so does
 * holding 8.Qf3? in the list before White plays it, or ...Qxh2# after it.
 */
function markedTrap({
  key,
  preview,
  steps,
  verdicts,
  refutation,
  playing,
  pointed,
  playable,
  lessonTraps,
}: {
  readonly key: PositionKey;
  readonly preview?: Preview;
  readonly steps?: ReadonlyMap<Uci, TrapStep>;
  readonly verdicts?: ReadonlyMap<Uci, EngineVerdict>;
  readonly refutation?: Uci;
  readonly playing?: ShownPlayback;
  readonly pointed?: BoardNote;
  readonly playable: readonly ShownPlayback[];
  /** The lesson's traps here and on the position before, each on the board its mistake leads to. */
  readonly lessonTraps: readonly MarkedTrap[];
}): MarkedTrap | undefined {
  if (playing) return ideaTrap(playing);
  if (previewedOpportunity(preview)) return undefined;
  if (pointed) return ideaTrap(notePlayback(playable.filter(isTrap), pointed));
  const lessonTrap = (board: PositionKey) => lessonTraps.find((trap) => trap.board === board);
  const answerHere = punishingAnswer(steps) ?? lessonTrap(key)?.answer ?? refutation;
  const here = (answer: Uci | undefined) => (answer ? { board: key, answer } : undefined);
  const candidate = previewedCandidate(preview);
  if (!candidate) return here(answerHere);
  const {
    move: { uci },
    next,
  } = candidate;
  const step = steps?.get(uci);
  if (uci === answerHere || (step && punishes(step))) return here(uci);
  if (isCountedMistake(step) && step.answer) return { board: next, answer: step.answer.uci };
  const punisher = verdicts?.get(uci)?.refutation;
  return lessonTrap(next) ?? (punisher ? { board: next, answer: punisher } : undefined);
}

/**
 * The lesson's traps on the board's position and the one before (`MarkedTrap`),
 * whichever notes the card shows; a hidden trap (`allowed`) none.
 */
function lessonTrapsOf(view: LessonView, allowed: (idea: BoardIdea) => boolean): MarkedTrap[] {
  return [...view.playedFrom, ...view.notes]
    .flatMap((shown) => noteIdeas(shown, allowed))
    .map(ideaTrap)
    .filter((marked) => marked !== undefined);
}

/**
 * A trap idea's own trap, on each board of its note where its pieces stand:
 * its mistake, played where the note is, answered by its next move.
 */
function ideaTrap(shown: ShownIdea | undefined): MarkedTrap | undefined {
  if (shown?.idea.type !== 'trap') return undefined;
  const { idea, at } = shown;
  return cached(ideaTraps, idea, at, () => {
    const [mistake, answer] = idea.moves;
    return mistake && answer
      ? { board: lastStep([mistake], parsePositionKey(at)).key, answer }
      : undefined;
  });
}

/** `ideaTrap` per trap idea and board, since the board asks again on every pointer move. */
const ideaTraps = new WeakMap<BoardIdea, Map<PositionKey, MarkedTrap | undefined>>();

/**
 * In Practice, the trap of the mistake the learner just answered, found or
 * missed (`Guidance.opportunity`), while the board is at rest: its marks
 * confirm the answer found, the line's or another the guide books, or hint
 * at the line's answer missed. Example: in the Berlin's 4.d3 Ne7 5.Nxe5?,
 * the trap is marked once the learner plays 5...c6, the answer, and also
 * after any other move. They stay off while the learner has a payoff move to
 * find (`payoffToFind`), since they would point at it.
 */
const answeredTrap = (
  view: LessonView,
  cue: ReachedCue | undefined,
  resting: boolean,
): MarkedTrap | undefined =>
  cue && resting && !payoffToFind(view, cue)
    ? { board: cue.key, answer: cue.found && cue.tried ? cue.tried : cue.line[1] }
    : undefined;

/**
 * The learner is to play the next of `cue`'s payoff moves, the game still
 * on its line: Practice tests that move. Example: after the Berlin's 6.Bc4?
 * Qa5+ 7.Nc3, the learner has 7...Qxe5 to find.
 */
const payoffToFind = (view: LessonView, cue: ReachedCue): boolean =>
  view.learnerToMove && view.ply <= followedTo(cue) && payoffAt(cue, view.ply) === 'playing';

/** The learner's move among `steps` that punishes the mistake just played, if any. */
function punishingAnswer(steps: ReadonlyMap<Uci, TrapStep> | undefined): Uci | undefined {
  for (const [uci, step] of steps ?? []) if (punishes(step)) return uci;
  return undefined;
}

/** Whether `step` is the learner's answer to a mistake. */
const punishes = (step: TrapStep) => step.kind === 'answer' && !!step.punishes;

/** Whether `shown` is a marked mistake's trap. */
const isTrap = ({ idea }: ShownIdea) => idea.type === 'trap';

/**
 * Whether `uci` is a candidate, which the candidates' own arrows mark: a rare
 * one too, whose arrow waits, but not a listed one the person played against
 * never plays, which draws none (`boardShown`).
 */
const isMarked = (view: LessonView, uci: Uci) =>
  view.candidates.some((row) => row.move.uci === uci && (row.rare || !neverPlayed(row)));

const isCandidate = (view: LessonView, uci: Uci | undefined) =>
  view.candidates.some(({ move }) => move.uci === uci);

/**
 * What the board draws: nothing while a note plays back or a set-up is
 * previewed; a pointed note's ideas alone; a sliding preview's ideas; a
 * picked-up piece's moves alone
 * (`liftable`: dragged or selected); or else the listed candidates, but for
 * those the person played against never plays, with only traps beside them
 * (every idea where none are listed); with `showMoves` off, the traps and the
 * ideas of the move just played instead. The other side's guides' ideas draw
 * only pointed at, or with a sliding preview the learner's own guides draw nothing for.
 */
function boardShown({
  candidates,
  liftable,
  preview,
  lifted,
  ideas,
  ownIdeas,
  playing,
  pointed,
  showMoves,
  moveIdeas,
}: {
  readonly candidates: readonly Candidate[];
  /** Every move a dragged or selected piece lights: rare candidates and top moves too. */
  readonly liftable: readonly Candidate[];
  readonly preview?: Preview;
  /** The square of the piece in hand: a drag, or a piece selected by a click. */
  readonly lifted?: Candidate['from'];
  readonly ideas: readonly ShownIdea[];
  /** Of `ideas`, those of the learner's own guides. */
  readonly ownIdeas: readonly ShownIdea[];
  readonly playing?: ShownPlayback;
  readonly pointed?: BoardNote;
  readonly showMoves: boolean;
  /** The ideas of the notes on the move just played. */
  readonly moveIdeas: ReadonlySet<BoardIdea>;
}): { readonly candidates: readonly Candidate[]; readonly drawn: readonly ShownIdea[] } {
  if (playing || previewedOpportunity(preview)) return { candidates: [], drawn: [] };
  if (pointed) {
    return { candidates: [], drawn: ideas.filter(({ idea }) => pointed.ideas?.includes(idea)) };
  }
  if (slidCandidate(preview)) {
    // Two sides' plans at once would read as one.
    const ownDraws = ownIdeas.some(({ idea }) => drawsOnBoard(idea));
    return { candidates: [], drawn: ownDraws ? ownIdeas : ideas };
  }
  if (lifted) return { candidates: liftable.filter(({ from }) => from === lifted), drawn: [] };
  if (!candidates.length) return { candidates, drawn: ownIdeas };
  if (showMoves)
    return {
      candidates: candidates.filter((row) => !neverPlayed(row)),
      drawn: ownIdeas.filter(isTrap),
    };
  return {
    candidates: [],
    drawn: ownIdeas.filter((shown) => isTrap(shown) || moveIdeas.has(shown.idea)),
  };
}

/** The idea card's notes when no move is previewed. */
function restingNotes(
  view: LessonView,
  explore: boolean,
  switches: LessonSwitches,
): readonly ShownNote[] {
  if (explore) return view.facing ? [...view.notes, ...view.facing.notes] : view.notes;
  return [...practiceNotes(view, switches.showTraps), ...freedNotes(view, switches.auto)];
}

/** The board's own card in Practice: what it may show of its notes and the last move's. */
function practiceNotes(view: LessonView, showTraps: boolean): readonly ShownNote[] {
  // The position's own notes would hint at the move. A trap's warning, on
  // the position or on the move into it, shows only with traps shown.
  if (view.learnerToMove) {
    const atCue = view.cue?.ply === view.ply;
    return view.notes.filter(
      (shown) => beforeMove(shown, showTraps) && !waits(shown) && !(atCue && heldNote(shown)),
    );
  }
  // Right after the learner's move: what it was for, now that it's played.
  // With traps hidden, no note holding a trap shows, on any position or
  // move, so the learner can still fall in; a trap fallen into shows through
  // `trap` instead, on its own card.
  // The card holds the position the move was played in too: its own notes,
  // which would have hinted at it (`LessonView.card`). Whatever names the
  // learner's move after this one waits (`LessonView.gaveAway`).
  return view.card.filter((shown) => !waits(shown)).filter(trapsAllow(showTraps));
}

/**
 * Whether Practice holds `shown` for naming a move the learner plays next
 * (`ShownNote.givesAway`): any such note but a trap's warning, which
 * follows "show traps" (`beforeMove`).
 */
const waits = (shown: ShownNote) => shown.givesAway && !hasTrap(shown.note);

/**
 * How many plies after its card a note that waited may come back: past that
 * it no longer reads as news of a move just played, as a plan named several
 * moves ahead wouldn't once they are all played.
 */
const FREED_WITHIN = 3;

/** How many plies more a note freed unread (`freedAt`) may take to come back: the learner's next turn. */
const UNREAD_GRACE = 2;

/** Whether the learner was to move after `ply` moves of the board's line. */
const learnerTurnAt = (view: LessonView, ply: number) =>
  (view.ply - ply) % 2 === 0 ? view.learnerToMove : !view.learnerToMove;

/**
 * In Practice, the notes an earlier card held (`LessonView.gaveAway`),
 * as news of the move that freed them (`freedAt`), so an opponent's reply
 * with auto play on doesn't take them away, unless they name the next move
 * again. A cue's mistake's notes show on its card (`mistakeNotes`), and a
 * trap fallen into's on the trap's. Example: the Berlin's note on 4.Bxc6,
 * "retake with dxc6", after 4...dxc6 and 5.d3.
 */
const freedNotes = (view: LessonView, auto: boolean): readonly GiveawayNote[] =>
  view.gaveAway.filter((shown) => {
    const freed = freedAt(view, shown, auto);
    return (
      !hasTrap(shown.note) &&
      freed !== undefined &&
      newsShown(view, freed) &&
      // Not named again at the board, `holds`' last ply.
      !shown.holds.at(-1) &&
      !(shown.ply === view.cue?.ply && heldNote(shown)) &&
      shown.note !== view.trap?.note.note
    );
  });

/**
 * The ply whose news a note an earlier card held comes back as: the first
 * where it names none of the learner's next moves, within `FREED_WITHIN`
 * plies of its card. Freed on the other side's turn and named again at
 * once, it went unread with auto play on, so it comes back where it is
 * freed next instead, within `UNREAD_GRACE` plies more. It comes back once.
 */
function freedAt(
  view: LessonView,
  { ply, holds }: GiveawayNote,
  auto: boolean,
): number | undefined {
  const freedFrom = (from: number) => holds.findIndex((held, n) => n >= from && !held);
  const first = freedFrom(1);
  if (first === -1 || first > FREED_WITHIN) return undefined;
  if (!auto || learnerTurnAt(view, ply + first) || !holds[first + 1]) return ply + first;
  const next = freedFrom(first + 2);
  return next !== -1 && next <= FREED_WITHIN + UNREAD_GRACE ? ply + next : undefined;
}

/**
 * Whether `shown`, a note on the other side's mistake, would name the
 * learner's answer: any note on the move but a trap's warning, which follows
 * "show traps" (`beforeMove`). Callers hold such notes on a cue's mistake,
 * which has an answer to find, and on any marked mistake previewed, where
 * guidance can't tell. Example: the Berlin's note on 5.Nxe5?, "kick the
 * bishop with c6 and ...Qa5+ comes next", shows once the learner has played
 * 5...c6 and 6...Qa5+, or missed one.
 */
const heldNote = (shown: ShownNote) => !isPositionNote(shown) && !hasTrap(shown.note);

/**
 * Whether the learner still has a move to play of a line of `length` moves
 * that starts with the other side's move `from`, the game on it so far:
 * Practice tests that move, so what names it waits. Example: the Berlin's
 * 5.Nxe5? c6 6.Bc4 Qa5+, until 6...Qa5+ is played.
 */
const learnerMoveAhead = (view: LessonView, from: number, length: number) =>
  view.ply < from + 2 * Math.floor(length / 2);

/** Whether the other side's trap, in Practice, names a move the learner has to play. */
const trapWaits = (view: LessonView, { trap, ply }: LandedTrap) =>
  !trap.learnerFalls && learnerMoveAhead(view, ply, trap.moves.length);

/** `learnerMoveAhead` in `cue`'s line, while the game plays it. */
const cueMoveAhead = (view: LessonView, cue: ReachedCue) =>
  view.ply <= followedTo(cue) && learnerMoveAhead(view, cue.ply - 1, cue.line.length);

/** A trap the learner's side can fall into: what "show traps" off hides (an opportunity stays shown). */
const isLearnerTrap = (idea: BoardIdea) => idea.type === 'trap' && idea.learnerFalls;

const hasTrap = (note: BoardNote) => note.ideas?.some(isLearnerTrap) ?? false;

/** Whether a note may show with "show traps" as set: a trap's warning only with traps shown. */
const trapsAllow =
  (showTraps: boolean) =>
  ({ note }: ShownNote) =>
    showTraps || !hasTrap(note);

/**
 * Whether a note shows in Practice before the learner moves: the move into
 * the position, not the position's own notes, which would hint at the move;
 * a trap's warning only with traps shown.
 */
const beforeMove = (shown: ShownNote, showTraps: boolean) =>
  hasTrap(shown.note) ? showTraps : !isPositionNote(shown);

/**
 * Whether news that comes with the line's move `ply` (a trap's last move, a
 * guide line's end) still shows: up to that move, and at the learner's turn
 * right after it, so an opponent's reply with auto play on doesn't take it
 * away before the learner reads it.
 */
export function newsShown(view: LessonView, ply: number): boolean {
  const movesAfter = view.ply - ply;
  return movesAfter <= 0 || (movesAfter === 1 && view.learnerToMove);
}

/**
 * Whether a trap's card still shows: as news of its last move the line plays.
 * A move off its sequence, by either side, takes the card away at once: the
 * learner's turn after it is no longer the trap's.
 */
function trapShown(view: LessonView, { ply, movesPlayed, trap }: LandedTrap): boolean {
  return alongLine(view, ply + movesPlayed, movesPlayed === trap.moves.length);
}

/**
 * Whether a story told along a line still shows: through `last`, the last of
 * the line's moves the game plays, and, where the story `ends` there, as that
 * move's news (`newsShown`).
 */
const alongLine = (view: LessonView, last: number, ends: boolean): boolean =>
  view.ply <= last || (ends && newsShown(view, last));

/**
 * The acts of the cue the board is in, in Explore away from the moves that
 * pick the opening: from the cue to the last move the game plays along its
 * line, and, once the whole line is played, as its news (`newsShown`). A
 * move off the line ends them at once, as it ends a trap's card.
 */
export function cueActs(view: LessonView, mode: LessonMode, picking: boolean): Acts | undefined {
  const { cue } = view;
  if (!cue || mode !== 'explore' || picking || view.ply < cue.ply) return undefined;
  const shown = alongLine(view, followedTo(cue), cue.followed === cue.line.length);
  return shown ? { cue, replied: view.ply > cue.ply, payoff: payoffAt(cue, view.ply) } : undefined;
}

/**
 * Whether the learner's answer to `cue` still shows: from that move along
 * the line's moves the game plays, and as news of the last of them where it
 * ends the answer's story: the whole line played, or a move off it before
 * then by either side, so a find reads as long as a miss.
 */
function answerShown(view: LessonView, cue: ReachedCue): boolean {
  if (cue.tried === undefined || view.ply <= cue.ply) return false;
  // The game plays a move past the line's moves it follows before its end:
  // off the line, and that move ends the story, a miss or a find off it.
  const left = cue.followed < cue.line.length && view.keys.length - 1 > followedTo(cue);
  const last = followedTo(cue) + (left ? 1 : 0);
  return alongLine(view, last, left || cue.followed === cue.line.length);
}

/** `cue`'s payoff move missed (`ReachedCue.missedPayoff`), once the board shows the miss. */
function missedPayoff(view: LessonView, cue: ReachedCue): Guidance['missedPayoff'] {
  const at = followedTo(cue);
  return cue.missedPayoff !== undefined && view.ply > at
    ? { key: view.keys[at], uci: cue.line[cue.missedPayoff] }
    : undefined;
}

/** `shown`'s ideas that `allowed` lets through, each with the position it is checked in. */
const noteIdeas = (shown: ShownNote, allowed: (idea: BoardIdea) => boolean): ShownIdea[] =>
  (shown.note.ideas ?? []).filter(allowed).map((idea) => ({ idea, at: shown.after }));

/**
 * One plan at a time on each position: two plans' numbered routes would read
 * as one sequence. A plan on another position doesn't hide this one's.
 */
function firstPlanOnly(ideas: readonly ShownIdea[]): readonly ShownIdea[] {
  const firstPlan = (at: PositionKey) =>
    ideas.find((shown) => shown.idea.type === 'plan' && shown.at === at);
  return ideas.filter((shown) => shown.idea.type !== 'plan' || shown === firstPlan(shown.at));
}

const playsBack = (shown: ShownIdea): shown is ShownPlayback =>
  shown.idea.type === 'plan' || shown.idea.type === 'line' || shown.idea.type === 'trap';

/** The idea of `note` among `playable` (see `Guidance.playable`), or undefined. */
export function notePlayback(
  playable: readonly ShownPlayback[],
  note: BoardNote,
): ShownPlayback | undefined {
  return playable.find(({ idea }) => note.ideas?.includes(idea));
}

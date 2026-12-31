/**
 * The opportunity list's rows: which set-ups and mistakes it lists, in what
 * order, and what each row says and opens. Pure; its component
 * (`src/components/lesson/OpportunityList.tsx`) draws them. Each set-up is
 * listed once: by a lesson row, else as the learner's own (`ownSetups`).
 */
import { lineSans, lineText, numberedMove } from '@/game/replay';
import {
  bySource,
  type OwnSetup,
  ownSetups,
  type SavedSetup,
  savedKey,
  savedOutline,
} from '@/opportunity/saved';
import type { ReplySource } from '@/opportunity/walk';
import type { Mark, MarkedPositions } from '@/progress/progress';

import { type Doubt, type Grounds, metersDoubt } from './doubt';
import type { Lesson, PositionKey, Uci } from './lesson';
import { opportunityMarks } from './marks';
import {
  lessonOpportunities,
  type MeterValues,
  type MistakeOpportunity,
  type SetupOpportunity,
  setupMeters,
} from './opportunities';
import { beforeShare, type GuideMove, type GuideOutline, guideOutline } from './opportunityGuide';
import { WHOLE_ROUTE } from './routeWalk';
import type { LineLeft } from './select';
import { type CountedShare, playedOnce } from './share';
import type { SetupPreview } from './view';

/** What a row says of its set-up or mistake, and what pressing it does. */
export interface OpportunityRow {
  /** The row's key: its set-up's position, else the one its mistake leads to (since lines transpose). */
  readonly key: PositionKey;
  /** What hovering or holding the row shows on the board. */
  readonly setup: SetupPreview;
  /** The set-up's entering move or the mistake, numbered: "5...Bc5". */
  readonly move: string;
  readonly name?: string;
  /** The two moves before `move`, which tell apart one move played after several: only without a `name` or `outline`. */
  readonly leadIn?: string;
  readonly meters: MeterValues;
  /** How often its likeliest mistake is played. */
  readonly mistake?: CountedShare;
  /** Where its line leaves the games of the person played against, so that none gets there. */
  readonly left?: LineLeft;
  /** What it shows, its meters or its moves' counts, rests on a single game of that person's. */
  readonly doubt?: Doubt;
  readonly mark?: Mark;
  /** A guided set-up's outline, whose line the row reads as cause and effect. */
  readonly outline?: GuideOutline;
  /** A guided set-up's way there from the board, at least two moves off. */
  readonly way?: RouteWords;
  /** The saved or found set-up the row lists, which its bookmark forgets or saves. */
  readonly own?: OwnSetup;
  readonly press: RowPress;
}

/** What a row says of the moves from the board to its set-up (`SetupPreview.route`), whose first is the board's next. */
export interface RouteWords {
  /** Its first moves: all those before `before` on a route of `WHOLE_ROUTE` or fewer, else only its first. */
  readonly lead: readonly GuideMove[];
  /** Moves between `lead` and `before` go unsaid. */
  readonly skips: boolean;
  /** The opponent's move before the entering move, with its share, where counted. */
  readonly before: GuideMove & CountedShare;
  readonly entering: GuideMove;
}

type RowPress =
  /** Opens the row's set-up's guide: the lesson's, or the saved or found one's (`from`). */
  | { readonly opens: 'guide'; readonly from?: OwnSetup['from'] }
  /** Plays `line` from the start and opens the row's opportunity: `hint` says so to screen readers. */
  | { readonly opens: 'game'; readonly line: readonly Uci[]; readonly hint: string };

/** A lesson's own row, with those set in under it. */
export interface LessonRow extends OpportunityRow {
  /** The listed set-ups further down its guide's tree (`nestRows`). */
  readonly nested: readonly OpportunityRow[];
  /** How many set-ups further down its tree no row lists. */
  readonly further: number;
}

/** The list, part by part. */
export interface OpportunityRows {
  readonly lesson: readonly LessonRow[];
  /** The saved set-ups by source, so no score ranks beside another source's. */
  readonly saved: readonly {
    readonly source: ReplySource;
    readonly rows: readonly OpportunityRow[];
  }[];
  readonly found: readonly OpportunityRow[];
}

/**
 * The whole list: the rows `ofLesson` (`lessonRows`), then those of the
 * `saved` and `found` set-ups no lesson row lists. A lesson row that lists
 * one forgets or saves it, and opens its guide where the lesson stores none.
 * `line` is the board's moves, which each row's route goes on from.
 */
export function opportunityRows(
  ofLesson: readonly LessonRow[],
  saved: readonly SavedSetup[],
  found: readonly SavedSetup[],
  line: readonly Uci[],
): OpportunityRows {
  const listed = new Set(
    ofLesson.flatMap((row) => [row, ...row.nested]).map((row) => row.setup.at),
  );
  const own = ownSetups(saved, found);
  const unlisted = [...own.values()].filter(({ setup }) => !listed.has(savedKey(setup)));
  const withOwn = <Row extends OpportunityRow>(row: Row): Row =>
    listing(row, own.get(row.setup.at));
  const unlistedSaves = unlisted.filter(({ from }) => from === 'saved').map(({ setup }) => setup);
  return {
    lesson: ofLesson.map((row) => ({ ...withOwn(row), nested: row.nested.map(withOwn) })),
    saved: bySource(unlistedSaves).map(({ source, setups }) => ({
      source,
      rows: setups.map((setup) => ownRow({ from: 'saved', setup }, line)),
    })),
    found: unlisted.filter(({ from }) => from === 'found').map((found) => ownRow(found, line)),
  };
}

/**
 * A lesson's `row`, listing the learner's `own` set-up at its position too,
 * if there is one: a press opens that one's guide, unless the lesson has its own.
 */
function listing<Row extends OpportunityRow>(row: Row, own: OwnSetup | undefined): Row {
  if (!own) return row;
  if (row.outline) return { ...row, own };
  return { ...row, own, press: { opens: 'guide', from: own.from } };
}

/**
 * A lesson's own rows, for its mistakes still ahead after `line`, against
 * `band`: its measured set-ups, best first, each with those further down its
 * guide set in under it, then its marked mistakes no set-up holds, best
 * first. The two parts rank apart, and what a person's games never get to goes
 * last. Their marks are of `shipped`, the lesson as its file has it, whose
 * lines Practice plays whoever is played against. Each row replays its line,
 * so a big lesson's take a moment.
 */
export function lessonRows({
  lesson,
  shipped,
  band,
  line,
  progress,
}: {
  readonly lesson: Lesson;
  readonly shipped: Lesson;
  readonly band: number | undefined;
  readonly line: readonly Uci[];
  readonly progress: MarkedPositions;
}): readonly LessonRow[] {
  const ranked = lessonOpportunities(lesson, band, line);
  const marks = opportunityMarks(shipped, progress, ranked);
  const setups = ranked.setups.map((setup, i) =>
    measuredRow(setup, line, marks.setups[i], guideOutline(lesson, setup.key, band)),
  );
  const mistakes = ranked.mistakes.map((mistake, i) => ({
    ...mistakeRow(mistake, line, marks.mistakes[i]),
    nested: [],
    further: 0,
  }));
  // Worded once the rows are nested, since only those listed say their way.
  const worded = <Row extends OpportunityRow>(row: Row): Row => {
    const { route } = row.setup;
    if (!row.outline || !route) return row;
    const way = [...line, ...route];
    return { ...row, way: routeWords(way, line.length, beforeShare(lesson, way, band)) };
  };
  const rows: readonly LessonRow[] = [
    ...nestRows(setups).map((row) => ({ ...worded(row), nested: row.nested.map(worded) })),
    ...mistakes,
  ];
  return [...rows.filter((row) => !isLeft(row)), ...rows.filter(isLeft)];
}

/** Whether a row, with all set in under it, is off the games of the person played against. */
const isLeft = ({ left, nested }: LessonRow) => !!left && nested.every((child) => child.left);

/** Whether a row's caption counts a move they played once: its `mistake`, or the move before its set-up. */
export const countsOnce = (mistake: CountedShare | undefined, outline?: GuideOutline) =>
  [mistake, outline?.before].some((played) => played && playedOnce(played));

/** What of a row a single game leaves in doubt: its meters (`metersDoubt`), or a count its caption shows. */
function rowDoubt(
  grounds: Grounds,
  mistake: CountedShare | undefined,
  outline?: GuideOutline,
): Doubt | undefined {
  const doubt = metersDoubt(grounds, outline, mistake);
  return doubt !== 'restsOnce' && countsOnce(mistake, outline) ? 'playedOnce' : doubt;
}

/**
 * A measured set-up as a row: a press opens its guide where the lesson
 * stores one, else plays up to the learner's entering move, for the learner
 * to play it (Definition), and a preview shows its likeliest mistake. Its
 * name is its guide's, else its likeliest named mistake's.
 */
function measuredRow(
  setup: SetupOpportunity,
  board: readonly Uci[],
  mark: Mark | undefined,
  outline: GuideOutline | undefined,
): OpportunityRow {
  const { key, san, line, cues } = setup;
  const [likeliest] = cues;
  // A guided row's likeliest mistake is its guide's, as its caption says.
  const cause = outline?.cause;
  const name = outline?.name ?? cues.find(({ move }) => move.mistake?.name)?.move.mistake?.name;
  const mistake = cause?.reply ?? likeliest;
  return {
    key,
    setup: {
      kind: 'setup',
      at: key,
      route: routeFrom(board, line),
      ...(cause
        ? { mistake: cause.reply.move.uci, reply: cause.reply.answer?.uci, mates: cause.mates }
        : { mistake: likeliest.move.uci, reply: likeliest.reply, mates: likeliest.mates }),
      ...(outline?.idea?.ideas && { ideas: outline.idea.ideas }),
    },
    move: numberedMove(san, line.length),
    name,
    leadIn: name || outline ? undefined : leadIn(line),
    meters: setupMeters(setup),
    mistake,
    left: setup.left,
    doubt: rowDoubt(setup, mistake, outline),
    mark,
    outline,
    press: outline
      ? { opens: 'guide' }
      : {
          opens: 'game',
          line: line.slice(0, -1),
          hint: 'Plays the line up to your set-up move',
        },
  };
}

/** A marked mistake as a row: a press plays Act I and the mistake, handing the learner the board at the cue. */
function mistakeRow(
  opportunity: MistakeOpportunity,
  board: readonly Uci[],
  mark: Mark | undefined,
): OpportunityRow {
  const { key, move, san, line, next, reply, reach, share, ofGames, mates, gain, left } =
    opportunity;
  const name = move.mistake?.name;
  return {
    key: next,
    setup: {
      kind: 'setup',
      at: key,
      route: routeFrom(board, line.slice(0, -1)),
      mistake: move.uci,
      reply,
      mates,
    },
    move: numberedMove(san, line.length),
    name,
    leadIn: name ? undefined : leadIn(line),
    meters: { reach, share, gain },
    mistake: { share, ofGames },
    left,
    doubt: rowDoubt(opportunity, opportunity),
    mark,
    press: { opens: 'game', line, hint: 'Plays the line up to your cue' },
  };
}

/**
 * A saved or found set-up as a row, opening its guide, from its own lines:
 * its line read as cause and effect, previewing its likeliest mistake. Its
 * meters are its source's: Set up its reach from where it was found,
 * Trapped and Gain an estimate's (the share of replies that are mistakes,
 * what each of those pays) until a measure walks its lines.
 */
function ownRow(own: OwnSetup, board: readonly Uci[]): OpportunityRow {
  const outline = savedOutline(own.setup);
  // No cause where its measure found no trap (`savedOutline`).
  const { key, entering, cause, before } = outline;
  const { line } = own.setup;
  const route = routeFrom(board, line);
  return {
    key,
    setup: {
      kind: 'setup',
      at: key,
      route,
      mistake: cause?.reply.move.uci,
      reply: cause?.reply.answer?.uci,
      mates: !!cause?.mates,
    },
    move: numberedMove(entering.san, line.length),
    meters: setupMeters(own.setup),
    mistake: cause?.reply,
    doubt: rowDoubt(own.setup, cause?.reply, outline),
    outline,
    way: route && routeWords(line, board.length, before),
    own,
    press: { opens: 'guide', from: own.from },
  };
}

/** The moves of `line` after the `board`'s, where it goes through the board. */
const routeFrom = (board: readonly Uci[], line: readonly Uci[]): readonly Uci[] | undefined =>
  board.length <= line.length && board.every((uci, n) => uci === line[n])
    ? line.slice(board.length)
    : undefined;

/**
 * What a row says of `line` after its first `from` moves, up to the entering
 * move, its last; `share` is that of the move before it. Nothing nearer than
 * two moves, where the guide's own words say it all.
 */
function routeWords(
  line: readonly Uci[],
  from: number,
  share: CountedShare | undefined,
): RouteWords | undefined {
  const last = line.length - 1;
  const ahead = line.length - from;
  if (ahead < 2) return undefined;
  const moves = lineSans(line).map((san, n): GuideMove => ({ uci: line[n], san, ply: n + 1 }));
  const skips = ahead > WHOLE_ROUTE;
  return {
    lead: moves.slice(from, skips ? from + 1 : last - 1),
    skips,
    before: { ...share, ...moves[last - 1] },
    entering: moves[last],
  };
}

/** The two moves before a line's last, numbered: "after 5.e5 Ne4"; nothing for a line that short. */
function leadIn(line: readonly Uci[]): string | undefined {
  const before = line.length - 1;
  return before < 2 ? undefined : `after ${lineText(line.slice(0, before), before - 2)}`;
}

/**
 * `rows`, the set-ups ranked best first, with each one further down a higher
 * row's guide moved under it; the ones no row of the list shows only counted
 * (`LessonRow.further`). A guide's `nested` holds the set-ups at every depth,
 * so this needs no walk of its own.
 */
function nestRows(rows: readonly OpportunityRow[]): LessonRow[] {
  const byKey = new Map(rows.map((row) => [row.key, row]));
  const placed = new Set<PositionKey>();
  const top: LessonRow[] = [];
  for (const row of rows) {
    if (placed.has(row.key)) continue;
    placed.add(row.key);
    const nested: OpportunityRow[] = [];
    let further = 0;
    for (const key of row.outline?.nested ?? []) {
      const child = byKey.get(key);
      if (!child) further++;
      else if (!placed.has(key)) {
        placed.add(key);
        nested.push(child);
      }
    }
    top.push({ ...row, nested, further });
  }
  return top;
}

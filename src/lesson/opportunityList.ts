/**
 * The opportunity list's rows: which set-ups and mistakes it lists, in what
 * order, and what each row says and opens. Pure; its component
 * (`src/components/lesson/OpportunityList.tsx`) draws them. They are those of
 * every guide at the board's position (`lessonsAt` in ./guides.ts). Each
 * set-up is listed once: by a lesson row, else as the learner's own (`ownSetups`).
 */
import { lineText, numberedMove } from '@/game/replay';
import {
  bySource,
  type LessonName,
  type OwnSetup,
  ownSetups,
  savedKey,
  savedOutline,
  type SetupsIn,
} from '@/opportunity/saved';
import type { ReplySource } from '@/opportunity/walk';
import type { Mark, MarkedPositions } from '@/progress/progress';

import { type Doubt, type Grounds, metersDoubt } from './doubt';
import type { PositionKey, Uci } from './lesson';
import { opportunityMarks } from './marks';
import {
  allOpportunities,
  type CountedLesson,
  type MeterValues,
  type MistakeOpportunity,
  type SetupOpportunity,
  setupMeters,
} from './opportunities';
import { type GuideOutline, guideOutline } from './opportunityGuide';
import type { LineLeft } from './select';
import { type CountedShare, playedOnce } from './share';
import type { SetupPreview } from './view';

/** What a row says of its set-up or mistake, and what pressing it does. */
export interface OpportunityRow {
  /** The row's key: its set-up's position, else the one its mistake leads to (since lines transpose). */
  readonly key: PositionKey;
  /** The lesson whose guide lists it, or the learner's own is of. */
  readonly guide: LessonName;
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
  /** The learner's saved or found set-up at its position, which its bookmark forgets or saves. */
  readonly own?: OwnSetup;
  readonly press: RowPress;
}

type RowPress =
  /** Opens the row's set-up's guide. */
  | ({ readonly opens: 'guide' } & Omit<GuideAt, 'key'>)
  /** Plays `line` from the start and opens the row's opportunity: `hint` says so to screen readers. */
  | { readonly opens: 'game'; readonly line: readonly Uci[]; readonly hint: string };

/** A guide to open: that of the set-up at `key` in the lesson with the id `lesson`, its own or the saved or found one there (`from`). */
export interface GuideAt {
  readonly key: PositionKey;
  readonly lesson: string;
  readonly from?: OwnSetup['from'];
}

/** A row of a lesson's own, with those set in under it. */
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
 * A set-up saved only in guides other than `guides`, the ids of those the list
 * shows, gets no row of its own, but the row that has it as found, with what was found, or as
 * a lesson's says it is saved.
 */
export function opportunityRows(
  ofLesson: readonly LessonRow[],
  saved: readonly SetupsIn[],
  found: SetupsIn,
  guides: readonly string[],
): OpportunityRows {
  const listed = new Set(
    ofLesson.flatMap((row) => [row, ...row.nested]).map((row) => row.setup.at),
  );
  const shows = ({ lesson }: Pick<SetupsIn, 'lesson'>) => guides.includes(lesson.id);
  // The guides shown speak first for a set-up saved in several.
  const own = ownSetups(
    [...saved].sort((a, b) => Number(shows(b)) - Number(shows(a))),
    found,
  );
  const hasSavedRow = (each: OwnSetup) => each.from === 'saved' && shows(each);
  const ownOf = ({ setup }: OwnSetup) => own.get(savedKey(setup))!;
  const unlisted = ({ setup }: OwnSetup) => !listed.has(savedKey(setup));
  const withOwn = <Row extends OpportunityRow>(row: Row): Row =>
    listing(row, own.get(row.setup.at));
  const saves = [...own.values()].filter((each) => hasSavedRow(each) && unlisted(each));
  return {
    lesson: ofLesson.map((row) => ({ ...withOwn(row), nested: row.nested.map(withOwn) })),
    saved: bySource(saves.map(({ setup }) => setup)).map(({ source, setups }) => ({
      source,
      rows: setups.map((setup) => ownRow(own.get(savedKey(setup))!)),
    })),
    found: found.setups
      .map((setup): OwnSetup => ({ from: 'found', lesson: found.lesson, setup }))
      .filter((each) => !hasSavedRow(ownOf(each)) && unlisted(each))
      .map((each) => ({ ...ownRow(each), own: ownOf(each) })),
  };
}

/** How many opportunities the list has of `lessons` together after `line`, with those `saved` in them that no lesson lists. */
export function countOpportunities(
  lessons: readonly CountedLesson[],
  saved: readonly SetupsIn[],
  line: readonly Uci[],
): number {
  const { setups, mistakes } = allOpportunities(lessons, line);
  const listed = new Set([...setups, ...mistakes].map(({ opportunity: { key } }) => key));
  const ids = new Set(lessons.map(({ shipped }) => shipped.id));
  const own = ownSetups(saved.filter(({ lesson }) => ids.has(lesson.id)));
  const unlisted = [...own.keys()].filter((key) => !listed.has(key));
  return setups.length + mistakes.length + unlisted.length;
}

/**
 * A lesson's `row`, listing the learner's `own` set-up at its position too,
 * if there is one: a press opens that one's guide, unless the lesson has its own.
 */
function listing<Row extends OpportunityRow>(row: Row, own: OwnSetup | undefined): Row {
  if (!own) return row;
  if (row.outline) return { ...row, own };
  return { ...row, own, press: opensOwn(own) };
}

/** Opens the guide of the learner's `own` set-up. */
const opensOwn = ({ from, lesson: { id } }: OwnSetup): RowPress => ({
  opens: 'guide',
  lesson: id,
  from,
});

/**
 * The rows of `lessons`' own opportunities still ahead after `line`, each
 * once (`allOpportunities`): their measured set-ups, best first, each with
 * those further down its guide set in under it, whichever lesson lists them,
 * then their marked mistakes no set-up holds, best first. The two parts rank
 * apart, and what a person's games never get to goes last. Each row replays
 * its line, so a big lesson's take a moment.
 */
export function lessonRows({
  lessons,
  guides,
  line,
  progress,
}: {
  readonly lessons: readonly CountedLesson[];
  /** All the guides at the position, also those the list is filtered from: a row's mark is the one its move has in the candidate list. */
  readonly guides: readonly CountedLesson[];
  readonly line: readonly Uci[];
  readonly progress: MarkedPositions;
}): readonly LessonRow[] {
  const ranked = allOpportunities(lessons, line);
  const marks = opportunityMarks(
    guides.map(({ shipped }) => shipped),
    progress,
  );
  const setups = ranked.setups.map(({ of: { lesson, band }, opportunity }) =>
    measuredRow(
      lesson,
      opportunity,
      marks.ofSetup(opportunity),
      guideOutline(lesson, opportunity.key, band),
    ),
  );
  const mistakes = ranked.mistakes.map(({ of: { lesson }, opportunity }) => ({
    ...mistakeRow(lesson, opportunity, marks.ofMistake(opportunity)),
    nested: [],
    further: 0,
  }));
  const rows: readonly LessonRow[] = [...nestRows(setups), ...mistakes];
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
  guide: LessonName,
  setup: SetupOpportunity,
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
    guide,
    setup: {
      kind: 'setup',
      at: key,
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
      ? { opens: 'guide', lesson: guide.id }
      : {
          opens: 'game',
          line: line.slice(0, -1),
          hint: 'Plays the line up to your set-up move',
        },
  };
}

/** A marked mistake as a row: a press plays Act I and the mistake, handing the learner the board at the cue. */
function mistakeRow(
  guide: LessonName,
  opportunity: MistakeOpportunity,
  mark: Mark | undefined,
): OpportunityRow {
  const { key, move, san, line, next, reply, reach, share, ofGames, mates, gain, left } =
    opportunity;
  const name = move.mistake?.name;
  return {
    key: next,
    guide,
    setup: { kind: 'setup', at: key, mistake: move.uci, reply, mates },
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
function ownRow(own: OwnSetup): OpportunityRow {
  const outline = savedOutline(own.setup);
  // No cause where its measure found no trap (`savedOutline`).
  const { key, entering, cause } = outline;
  return {
    key,
    guide: own.lesson,
    setup: {
      kind: 'setup',
      at: key,
      mistake: cause?.reply.move.uci,
      reply: cause?.reply.answer?.uci,
      mates: !!cause?.mates,
    },
    move: numberedMove(entering.san, own.setup.line.length),
    meters: setupMeters(own.setup),
    mistake: cause?.reply,
    doubt: rowDoubt(own.setup, cause?.reply, outline),
    outline,
    own,
    press: opensOwn(own),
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

/**
 * The opportunity list's rows: which set-ups and mistakes it lists, in what
 * order, and what each row says and opens. Pure; its component
 * (`src/components/lesson/OpportunityList.tsx`) draws them. Owns the rule
 * that each set-up is listed once: by a lesson row, else as saved, else as
 * found.
 */
import { lineText, numberedMove } from '@/game/replay';
import { bySource, type SavedSetup, savedKey, savedOutline } from '@/opportunity/saved';
import type { ReplySource } from '@/opportunity/walk';
import type { Mark, MarkedPositions } from '@/progress/progress';

import type { Lesson, PositionKey, Uci } from './lesson';
import { opportunityMarks } from './marks';
import {
  lessonOpportunities,
  type MeterValues,
  type MistakeOpportunity,
  type SetupOpportunity,
  setupMeters,
} from './opportunities';
import { type GuideOutline, guideOutline } from './opportunityGuide';
import type { SetupPreview } from './view';

/** A set-up of the learner's own: one they saved, or one the set-up estimate found. */
export interface OwnSetup {
  readonly from: 'saved' | 'found';
  readonly setup: SavedSetup;
}

/** What a row says of its set-up or mistake, and what pressing it does. */
export interface OpportunityRow {
  /** The row's key: its set-up's position, else the one its mistake leads to (since lines transpose). */
  readonly key: PositionKey;
  /** What hovering or holding the row shows on the board. */
  readonly setup: SetupPreview;
  /** The set-up's entering move or the mistake, numbered: "5...Bc5". */
  readonly move: string;
  readonly name?: string;
  /** The two moves before `move`, which tell apart one move played after several: only without a `name`. */
  readonly leadIn?: string;
  readonly meters: MeterValues;
  readonly mark?: Mark;
  /** A guided set-up's outline, whose line the row reads as cause and effect. */
  readonly outline?: GuideOutline;
  /** The saved or found set-up the row lists, which its bookmark forgets or saves. */
  readonly own?: OwnSetup;
  readonly press: RowPress;
}

export type RowPress =
  /** Opens the guide at `key`: the lesson's, or the saved or found one's (`from`). */
  | { readonly opens: 'guide'; readonly key: PositionKey; readonly from?: OwnSetup['from'] }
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
 * The learner's own set-ups, each once: the `saved`, then the `found` they
 * haven't saved.
 */
export function ownSetups(
  saved: readonly SavedSetup[],
  found: readonly SavedSetup[],
): readonly OwnSetup[] {
  const kept = new Set(saved.map(savedKey));
  return [
    ...saved.map((setup) => ({ from: 'saved', setup }) as const),
    ...found
      .filter((setup) => !kept.has(savedKey(setup)))
      .map((setup) => ({ from: 'found', setup }) as const),
  ];
}

/**
 * The whole list: the `lesson`'s rows (`lessonRows`), then those of the
 * `saved` and `found` set-ups no lesson row lists. A lesson row that lists
 * one forgets or saves it, and opens its guide where the lesson stores none.
 */
export function opportunityRows(
  lesson: readonly LessonRow[],
  saved: readonly SavedSetup[],
  found: readonly SavedSetup[],
): OpportunityRows {
  const listed = new Set(lesson.flatMap((row) => [row, ...row.nested]).map((row) => row.setup.at));
  const own = new Map(ownSetups(saved, found).map((each) => [savedKey(each.setup), each]));
  const unlisted = [...own].flatMap(([key, each]) => (listed.has(key) ? [] : [each]));
  const setupsFrom = (from: OwnSetup['from']) =>
    unlisted.filter((each) => each.from === from).map(({ setup }) => setup);
  const withOwn = <Row extends OpportunityRow>(row: Row): Row =>
    listing(row, own.get(row.setup.at));
  return {
    lesson: lesson.map((row) => ({ ...withOwn(row), nested: row.nested.map(withOwn) })),
    saved: bySource(setupsFrom('saved')).map(({ source, setups }) => ({
      source,
      rows: setups.map((setup) => ownRow({ from: 'saved', setup })),
    })),
    found: setupsFrom('found').map((setup) => ownRow({ from: 'found', setup })),
  };
}

/** A lesson's `row`, listing the learner's `own` set-up at its position too, if there is one. */
function listing<Row extends OpportunityRow>(row: Row, own: OwnSetup | undefined): Row {
  if (!own) return row;
  if (row.outline) return { ...row, own };
  return { ...row, own, press: { opens: 'guide', key: row.setup.at, from: own.from } };
}

/**
 * A lesson's own rows, for its mistakes still ahead after `line`, against
 * `band`: its measured set-ups, best first, each with those further down its
 * guide set in under it, then its marked mistakes no set-up holds, best
 * first. The two parts rank apart. Each row replays its line, so a big
 * lesson's take a moment.
 */
export function lessonRows(
  lesson: Lesson,
  band: number | undefined,
  line: readonly Uci[],
  progress: MarkedPositions,
): readonly LessonRow[] {
  const ranked = lessonOpportunities(lesson, band, line);
  const marks = opportunityMarks(lesson, progress, ranked);
  const setups = ranked.setups.map((setup, i) =>
    measuredRow(setup, marks.setups[i], guideOutline(lesson, setup.key, band)),
  );
  return [
    ...nestRows(setups),
    ...ranked.mistakes.map((mistake, i) => ({
      ...mistakeRow(mistake, marks.mistakes[i]),
      nested: [],
      further: 0,
    })),
  ];
}

/**
 * A measured set-up as a row: a press opens its guide where the lesson
 * stores one, else plays up to the learner's entering move, for the learner
 * to play it (Definition), and a preview shows its likeliest mistake. Its
 * name is its guide's, else its likeliest named mistake's.
 */
function measuredRow(
  setup: SetupOpportunity,
  mark: Mark | undefined,
  outline: GuideOutline | undefined,
): OpportunityRow {
  const { key, san, line, cues } = setup;
  const [likeliest] = cues;
  // A guided row's likeliest mistake is its guide's, as its caption says.
  const cause = outline?.cause;
  return {
    key,
    setup: {
      kind: 'setup',
      at: key,
      ...(cause
        ? { mistake: cause.reply.move.uci, reply: cause.reply.answer?.uci, mates: cause.mates }
        : { mistake: likeliest.move.uci, reply: likeliest.reply, mates: likeliest.mates }),
      ...(outline?.idea?.ideas && { ideas: outline.idea.ideas }),
    },
    ...wording(
      line,
      san,
      outline?.name ?? cues.find((cue) => cue.move.mistake?.name)?.move.mistake?.name,
    ),
    meters: setupMeters(setup),
    mark,
    outline,
    press: outline
      ? { opens: 'guide', key }
      : {
          opens: 'game',
          line: line.slice(0, -1),
          hint: 'Plays the line up to your set-up move',
        },
  };
}

/** A marked mistake as a row: a press plays Act I and the mistake, handing the learner the board at the cue. */
const mistakeRow = (
  { key, move, san, line, next, reply, reach, share, mates, gain }: MistakeOpportunity,
  mark: Mark | undefined,
): OpportunityRow => ({
  key: next,
  setup: { kind: 'setup', at: key, mistake: move.uci, reply, mates },
  ...wording(line, san, move.mistake?.name),
  meters: { reach, share, gain },
  mark,
  press: { opens: 'game', line, hint: 'Plays the line up to your cue' },
});

/**
 * A saved or found set-up as a row, opening its guide, from its own lines:
 * its line read as cause and effect, previewing its likeliest mistake. Its
 * meters are its source's: Set up its reach from where it was found,
 * Trapped and Gain an estimate's (the share of replies that are mistakes,
 * what each of those pays) until a measure walks its lines.
 */
function ownRow(own: OwnSetup): OpportunityRow {
  const { line, reach, trapped, gain } = own.setup;
  const outline = savedOutline(own.setup);
  // No cause where its measure found no trap (`savedOutline`).
  const { key, entering, cause } = outline;
  return {
    key,
    setup: {
      kind: 'setup',
      at: key,
      mistake: cause?.reply.move.uci,
      reply: cause?.reply.answer?.uci,
      mates: !!cause?.mates,
    },
    ...wording(line, entering.san),
    meters: { reach, share: trapped, gain },
    outline,
    own,
    press: { opens: 'guide', key, from: own.from },
  };
}

/** How a row names `line`'s last move, `san`: by `name` where it has one. */
const wording = (line: readonly Uci[], san: string, name?: string) => ({
  move: numberedMove(san, line.length),
  name,
  leadIn: name ? undefined : leadIn(line),
});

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

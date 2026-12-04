/**
 * Names and explains each set-up the importer wrote (docs/plans/opportunity-
 * guide.md, piece 8): Fable reads the set-up's guide, the opponent's replies
 * with their shares and how each likeliest line ends, and answers with a
 * short name and one idea note whose drawings are the pieces that make the
 * trap work. The guide shows both (`SetupMeasure.name`, `SetupMeasure.idea`).
 * The note passes the explain step's guards (./notes.ts), read against the
 * set-up's best defence; a refused name or note is asked again once with why.
 * Its answers are kept in scripts/import-study/answers/<name>-setups.jsonl,
 * so `--no-model` rebuilds them.
 */
import { makeFen } from 'chessops/fen';
import type { Color } from 'chessops/types';

import { percent } from '@/analysis/quality';
import { numberedLine, playLine } from '@/game/replay';
import { setupNameProblem } from '@/lesson/check';
import type { AiModel, Lesson, Note, PositionKey } from '@/lesson/lesson';
import {
  likeliestLine,
  opportunityGuide,
  type GuideReply,
  type OpportunityGuide,
} from '@/lesson/opportunityGuide';
import { RATING_BANDS } from '@/lichess/explorer';

import { answersSchema, asAnswer, type Answer } from '../convert/answer';
import { claudeCli, MODELS, type Ask } from '../convert/claude';
import { hash, legalMoves, pieces } from '../convert/comments';
import { sans, startOf } from '../engineCheck';
import { FIND_BAND } from '../finderHost';
import { played } from '../study';
import { judgedAnswers, type Refusal } from './judged';
import { explainedNote } from './notes';
import { SETUP_EXPLAIN, SETUP_REFUSED } from './prompt';

/** Set-ups per request: each needs a look at several lines. */
const BATCH = 5;

/** One set-up as the model reads it. */
export interface SetupItem {
  /** Stable across imports: the set-up's position. */
  readonly id: string;
  /** Every move from the start, ending with the entering move, like `1.e4 e5 2.Nf3 Nf6`. */
  readonly line: string;
  /** The learner's move that makes the set-up, in SAN. */
  readonly move: string;
  readonly fenBefore: string;
  /** The set-up. */
  readonly fenAfter: string;
  readonly piecesAfter: Readonly<Record<Color, string>>;
  readonly legalAfter: readonly string[];
  readonly variation: string;
  /** The opponent's replies in the guide, most played at `FIND_BAND` first. */
  readonly replies: readonly SetupReply[];
  /** The notes the lesson already shows with the entering move. */
  readonly notesHere: readonly string[];
  /** Only when asked again: the names and notes written before and why they were refused. */
  readonly refused?: readonly Refusal[];
}

export interface SetupReply {
  readonly move: string;
  /** Its share at `FIND_BAND`, like "15%", where counted. */
  readonly share?: string;
  readonly mistake: boolean;
  readonly best?: true;
  /** The reply and its likeliest line on to where it ends, like "6.Bg5 Nxe4 7.Bxd8 Bxf2+ 8.Ke2 Bg4#". */
  readonly line: string;
  readonly ends: NonNullable<GuideReply['end']> | 'open';
}

/** The model's answer for a set-up: its note, as the explain step's, and its name. */
export interface SetupAnswer extends Answer {
  readonly name: string;
}

const asSetupAnswer = (value: unknown): SetupAnswer | undefined => {
  const answer = asAnswer(value) as SetupAnswer | undefined;
  return typeof answer?.name === 'string' ? answer : undefined;
};

/** The model runner for set-ups, keeping its answers in `cacheFile`. */
export function setupCli(options: {
  readonly learner: Color;
  readonly cacheFile: string;
  readonly callModel: boolean;
}) {
  return claudeCli<SetupItem, SetupAnswer>({
    ...options,
    answer: { schema: answersSchema(['name']), read: asSetupAnswer },
    prompt: SETUP_EXPLAIN,
    effort: 'medium',
    batch: BATCH,
    step: 'set-ups',
  });
}

/** What the model's answer for a set-up gives once judged: what passed, and what was refused. */
export interface NamedSetup {
  readonly name?: string;
  readonly idea?: Note;
  readonly refused: readonly Refusal[];
}

export interface SetupsReport {
  /** Set-ups with a guide, all asked about (or answered from the file). */
  readonly asked: number;
  readonly named: number;
  readonly explained: number;
  /** Set-ups whose name or note was refused on the first answer, and asked again. */
  readonly retried: number;
  /** What was refused on both answers, with why the second was. */
  readonly refused: readonly Refusal[];
  /** Set-ups left with no usable answer. */
  readonly unanswered: number;
}

/** `lesson` with a name and an idea on every set-up the model names and explains. */
export async function explainSetups(
  lesson: Lesson,
  ask: Ask<SetupItem, SetupAnswer>,
): Promise<{ lesson: Lesson; report: SetupsReport }> {
  const items = setupItems(lesson);
  const { results, first, retried } = await judgedAnswers(
    MODELS.explain,
    items.map(({ item }) => item),
    ask,
    judgedSetup,
    ({ refused }) => refused,
    SETUP_REFUSED,
  );
  const positions = { ...lesson.positions };
  let named = 0;
  let explained = 0;
  let unanswered = 0;
  for (const { key, item } of items) {
    // What passed in a refused first answer stands where the retry's doesn't:
    // the name and idea are judged apart, both about this one set-up.
    const before = first.get(item.id);
    const { name = before?.name, idea = before?.idea } = results.get(item.id) ?? {};
    if (name) named++;
    if (idea) explained++;
    if (!name && !idea) unanswered++;
    const position = positions[key];
    if (position.setup && (name || idea))
      positions[key] = { ...position, setup: { ...position.setup, name, idea } };
  }
  const values = [...results.values()];
  return {
    lesson: { ...lesson, positions },
    report: {
      asked: items.length,
      named,
      explained,
      retried,
      refused: values.flatMap(({ refused }) => refused),
      unanswered,
    },
  };
}

/** `answer` for the set-up `item`, credited to `model`: its name and note where they pass. */
export function judgedSetup(answer: SetupAnswer, item: SetupItem, model: AiModel): NamedSetup {
  const name = answer.name.trim();
  const nameProblem = setupNameProblem(name);
  const best = item.replies.find((reply) => reply.best);
  // The guards weigh a claimed win against the set-up's best defence.
  const guarded = { ...item, engine: { reply: best?.move } };
  const explained = explainedNote(answer, guarded, model);
  return {
    ...(!nameProblem && { name }),
    ...('note' in explained && { idea: explained.note }),
    refused: [
      ...(nameProblem ? [{ text: name, why: `its name ${nameProblem}` }] : []),
      ...('refused' in explained ? [explained.refused] : []),
    ],
  };
}

/** Every set-up of `lesson` with a guide, as the model reads it, in the lesson's order. */
export function setupItems(
  lesson: Lesson,
): { readonly key: PositionKey; readonly item: SetupItem }[] {
  const band = RATING_BANDS.indexOf(FIND_BAND);
  return Object.entries(lesson.positions).flatMap(([key, { setup }]) => {
    const guide = setup?.lines && opportunityGuide(lesson, key, band);
    return guide ? [{ key, item: setupItem(lesson, guide) }] : [];
  });
}

function setupItem(lesson: Lesson, guide: OpportunityGuide): SetupItem {
  const { line, entering } = guide;
  // `before` starts at the lesson's start and is played on in place up to the entering move.
  const before = startOf(lesson);
  const beforeKey = Array.from(playLine(line.slice(0, -1), before), ({ key }) => key).at(-1)!;
  const after = played(before, entering.uci);
  const position = lesson.positions[beforeKey];
  const entered = position.moves.find(({ uci }) => uci === entering.uci);
  const fenAfter = makeFen(after.toSetup());
  return {
    id: hash(fenAfter),
    line: sans(lesson, line),
    move: entering.san,
    fenBefore: makeFen(before.toSetup()),
    fenAfter,
    piecesAfter: pieces(after),
    legalAfter: legalMoves(after),
    variation: lesson.variations[position.variation].name,
    replies: guide.replies.map(setupReply),
    notesHere: (entered?.notes ?? []).map(({ text }) => text),
  };
}

/** `reply` as the model reads it: its share, and its likeliest line to where it ends. */
function setupReply(reply: GuideReply): SetupReply {
  const line = likeliestLine(reply);
  const moves = line.flatMap(({ move, answer }) => (answer ? [move, answer] : [move]));
  return {
    move: reply.move.san,
    ...(reply.share !== undefined && { share: percent(reply.share) }),
    mistake: reply.cost !== undefined,
    ...(reply.best && { best: true }),
    line: numberedLine(
      moves.map(({ san }) => san),
      moves[0].ply,
    ),
    ends: line.at(-1)!.end ?? 'open',
  };
}

/** `report` as lines for the person running the import. */
export function setupsReport({
  asked,
  named,
  explained,
  retried,
  refused,
  unanswered,
}: SetupsReport): string {
  return [
    `set-up ideas: asked ${MODELS.explain} about ${asked} set-ups: ${named} named, ${explained} explained, ${retried} asked again after a refusal, ${refused.length} refused twice, ${unanswered} unanswered`,
    ...refused.map(({ text, why }) => `  "${text}": ${why}`),
  ].join('\n');
}

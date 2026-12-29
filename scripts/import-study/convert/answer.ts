/**
 * What the model answers for each comment: the lesson's ideas as the model
 * writes them, with moves in SAN rather than UCI (the converter replays them),
 * and what an answer must look like, in a reply and in an answers file
 * (`answerShape`).
 */
import type { Color, SquareName } from 'chessops/types';

import {
  EVALUATIONS,
  FILE_FEATURES,
  IMBALANCE_KINDS,
  RELATIONS,
  SQUARE_FEATURES,
  type AiEffort,
  type AiModel,
  type AiWriter,
  type Evaluation,
  type ImbalanceKind,
  type Relation,
  type Route,
  type StructureFeature,
} from '@/lesson/lesson';

import { fits, type Schema } from './schema';

export interface Answer {
  readonly id: string;
  /**
   * Who wrote it, where that isn't the model asked: the asking step has its own
   * writers (`Step.writers` in ./ask.ts), or a review corrected the stored answer.
   */
  readonly model?: AiModel;
  readonly effort?: AiEffort;
  /** A review corrected the stored answer and which model did isn't recorded, so its notes name none. */
  readonly writerUnknown?: true;
  readonly notes: readonly AnswerNote[];
}

/** Who wrote `answer`, which `asked` was asked for. */
export const writerOf = ({ model, effort }: Answer, asked: AiModel): AiWriter =>
  model ? { model, effort } : { model: asked };

const NOTE_ABOUT = ['move', 'before', 'trap'] as const;
export type NoteAbout = (typeof NOTE_ABOUT)[number];

export interface AnswerNote {
  /**
   * About the position after the commented move (its note), before it (that
   * position's note), or where the comment's trap starts (`Comment.trapStart`).
   */
  readonly about: NoteAbout;
  readonly text: string;
  readonly ideas: readonly AnswerIdea[];
}

export type AnswerIdea =
  | {
      readonly type: 'purpose';
      readonly from: SquareName;
      readonly relation: Relation;
      readonly targets: SquareName[];
    }
  | {
      readonly type: 'pressure';
      readonly side: Color;
      readonly target: SquareName;
      readonly attackers: SquareName[];
      readonly defenders: SquareName[];
    }
  | {
      readonly type: 'plan';
      readonly side: Color;
      readonly routes: Route[];
      readonly goals?: SquareName[];
    }
  | {
      readonly type: 'threat';
      readonly side: Color;
      readonly move: string;
      readonly answer?: string;
    }
  | {
      readonly type: 'trap';
      readonly moves: string[];
      readonly verdict: Evaluation | 'losesMaterial';
    }
  | { readonly type: 'line'; readonly moves: string[]; readonly verdict: Evaluation }
  | { readonly type: 'structure'; readonly side: Color; readonly features: AnswerFeature[] }
  | { readonly type: 'imbalance'; readonly side: Color; readonly kind: ImbalanceKind }
  | { readonly type: 'evaluation'; readonly value: Evaluation };

/** A structure feature, with a pawn break's move in SAN. */
export type AnswerFeature =
  | Exclude<StructureFeature, { kind: 'pawnBreak' }>
  | { readonly kind: 'pawnBreak'; readonly move: string };

// ---------------------------------------------------------------- schema

const strings = (pattern?: string): Schema => ({
  type: 'array',
  items: { type: 'string', ...(pattern && { pattern }) },
});
const squares = strings('^[a-h][1-8]$');
const files = strings('^[a-h]$');
const side: Schema = { enum: ['white', 'black'] };
const evaluation = { enum: EVALUATIONS };

/** An object schema whose properties are all required except `optional`. */
const object = (properties: Record<string, Schema>, optional: readonly string[] = []): Schema => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
  additionalProperties: false,
});
const kind = (name: string): Schema => ({ const: name });

const feature: Schema = {
  anyOf: [
    object({ kind: { enum: SQUARE_FEATURES }, squares }),
    object({ kind: { enum: FILE_FEATURES }, files }),
    object({ kind: kind('pawnBreak'), move: { type: 'string' } }),
  ],
};

const idea: Schema = {
  anyOf: [
    object({
      type: kind('purpose'),
      from: { type: 'string' },
      relation: { enum: RELATIONS },
      targets: squares,
    }),
    object({
      type: kind('pressure'),
      side,
      target: { type: 'string' },
      attackers: squares,
      defenders: squares,
    }),
    object(
      {
        type: kind('plan'),
        side,
        routes: {
          type: 'array',
          items: object(
            { from: { type: 'string' }, to: { type: 'string' }, moves: { type: 'integer' } },
            ['moves'],
          ),
        },
        goals: squares,
      },
      ['goals'],
    ),
    object({ type: kind('threat'), side, move: { type: 'string' }, answer: { type: 'string' } }, [
      'answer',
    ]),
    object({
      type: kind('trap'),
      moves: strings(),
      verdict: { enum: [...evaluation.enum, 'losesMaterial'] },
    }),
    object({ type: kind('line'), moves: strings(), verdict: evaluation }),
    object({ type: kind('structure'), side, features: { type: 'array', items: feature } }),
    object({ type: kind('imbalance'), side, kind: { enum: IMBALANCE_KINDS } }),
    object({ type: kind('evaluation'), value: evaluation }),
  ],
};

/** Which answers a step asks for: notes `about` any of those, and the string fields `named` (a set-up's `name`, say). */
interface AnswerKind<N extends string = never> {
  readonly about?: readonly NoteAbout[];
  readonly named?: readonly N[];
}

/** The JSON Schema of the answer for one item: its id, its `named` fields and its notes. */
export const answerSchema = ({ about = NOTE_ABOUT, named = [] }: AnswerKind<string> = {}) =>
  object({
    id: { type: 'string' },
    ...Object.fromEntries(named.map((field) => [field, { type: 'string' } as const])),
    notes: {
      type: 'array',
      items: object({
        about: { enum: about },
        text: { type: 'string' },
        ideas: { type: 'array', items: idea },
      }),
    },
  });

/** What a step's answers must look like, wherever one is read. */
export interface AnswerShape<A extends Answer = Answer> {
  /** The JSON Schema of a whole reply: an answer for each item asked about. */
  readonly reply: Schema;
  /**
   * The answers in a reply's `output` that fit the schema in full. Not every
   * command line holds its model to it, and a stored answer that breaks it
   * would break every later run.
   */
  readonly inReply: (output: unknown) => A[];
  /**
   * Whether an answers file's `row` has an answer's outline: less than the
   * schema asks, so an answer stored under an earlier schema still answers.
   * Its ideas are checked one by one later, and it may name its writer, which
   * the schema has no field for.
   */
  readonly stored: (row: unknown) => row is A;
}

/** The shape of the answers of one kind. */
export function answerShape<N extends string = never>(
  kind: AnswerKind<N> = {},
): AnswerShape<Answer & Readonly<Record<N, string>>> {
  type Named = Answer & Readonly<Record<N, string>>;
  const schema = answerSchema(kind);
  const { named = [] } = kind;
  return {
    reply: object({ comments: { type: 'array', items: schema } }),
    inReply(output) {
      const { comments = [] } = (output ?? {}) as { comments?: unknown[] };
      return comments.filter((each): each is Named => fits(schema, each));
    },
    stored: (row): row is Named => {
      const answer = row as Named | null;
      return (
        typeof answer?.id === 'string' &&
        named.every((field) => typeof answer[field] === 'string') &&
        Array.isArray(answer.notes) &&
        answer.notes.every(
          (note) =>
            NOTE_ABOUT.includes(note?.about) &&
            typeof note.text === 'string' &&
            Array.isArray(note.ideas),
        )
      );
    },
  };
}

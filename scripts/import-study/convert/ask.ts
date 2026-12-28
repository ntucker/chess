/**
 * Asks a model for the importer's AI steps, through the command line of the
 * plan it runs on (./claude.ts, ./codex.ts). Each answer is kept by its
 * comment, model and prompt in the study's committed answers file, so a
 * stopped run resumes, a rerun anywhere asks nothing, and only comments whose
 * text or position changed are asked again.
 */
import { createHash } from 'node:crypto';

import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';

import { colorName } from '@/game/replay';
import type { AiModel } from '@/lesson/lesson';

import { answersFile } from '../jsonLines';

import { asAnswer, SCHEMA, type Answer } from './answer';
import { claudeJson } from './claude';
import { codexJson } from './codex';
import { MissingCommand } from './command';
import type { Comment } from './comments';
import { PROMPT } from './prompt';

/**
 * The models the AI steps ask: Sonnet converts, and Opus retries what the
 * checker refused. The ideas no guide gives (../explain) are asked of
 * `explain`, Fable, which wrote the first lessons' and whose name their
 * answers are stored by; `IDEA_WRITERS` write them now.
 */
export const MODELS = {
  convert: 'claude-sonnet-5-5',
  retry: 'claude-opus-5-5',
  explain: 'claude-fable-5-2',
} as const satisfies Record<string, AiModel>;

/**
 * Answers for `items` (comments, unless the runner was made for others) by id; an
 * item left out could not be answered this time. `addendum` goes after the
 * prompt, for a retry that needs more instructions (`REWORD`); without one,
 * the cache keys are the same as before addenda existed, so stored answers
 * still match.
 */
export type Ask<T = Comment, A extends Answer = Answer> = (
  model: AiModel,
  items: readonly T[],
  addendum?: string,
) => Promise<Map<string, A>>;

/** Comments per request by default: enough to share the prompt, few enough to answer carefully. */
const BATCH = 20;
/** Requests at once. */
export const PARALLEL = 4;

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface Writer {
  readonly model: AiModel;
  /** How hard it thinks; its command line's default when absent. */
  readonly effort?: Effort;
}

/**
 * Who writes the ideas no guide gives, the first that can: Codex where its
 * command line is signed in, and Opus elsewhere and past the plan's limit.
 * Graded blind on 60 moves and set-ups, both did as well as Fable, at little or
 * none of its cost.
 */
export const IDEA_WRITERS: readonly Writer[] = [
  { model: 'gpt-6.3-astra', effort: 'medium' },
  { model: 'claude-opus-5-6', effort: 'low' },
];

/** What the model answers with: a JSON Schema, and a reader that refuses anything else. */
export interface AnswerShape<A extends Answer> {
  readonly schema: object;
  readonly read: (value: unknown) => A | undefined;
}

/** The converter's answers: notes for each item. */
const NOTES: AnswerShape<Answer> = { schema: SCHEMA, read: asAnswer };

interface Options<T, A extends Answer = Answer> {
  readonly learner: Color;
  /** The system prompt, with {LEARNER} and {OPPONENT} for the sides; the comment converter's by default. */
  readonly prompt?: string;
  /**
   * What an answer is stored by, besides the model and the prompt: the whole
   * item by default, so an answer is asked again when anything in it changes.
   */
  readonly keyOf?: (item: T) => unknown;
  /**
   * Whether an answer the file holds for another version of an item (the same
   * id under another key, or under an older prompt) still answers `item`:
   * it is then kept rather than asked again. Without it, none is.
   */
  readonly keeps?: (answer: A, item: T) => boolean;
  /**
   * Who answers in place of the model asked, the first that can. An answer is
   * stored by the model asked and names its writer (`Answer.model`), so
   * another choice of writers asks nothing again. By default, the model asked.
   */
  readonly writers?: readonly Writer[];
  /** Items per request. */
  readonly batch?: number;
  /** The step's name in log lines. */
  readonly step?: string;
  /** The study's answers file (JSON lines), committed beside the importer. */
  readonly cacheFile: string;
  /** False answers only from the file and calls no model: other items stay unanswered. */
  readonly callModel?: boolean;
  readonly log?: (message: string) => void;
}

export interface ModelRunner<T, A extends Answer = Answer> {
  readonly ask: Ask<T, A>;
  /** Rewrites the answers file with only the answers this run used, so stale ones don't pile up. */
  readonly saveUsed: () => void;
}

/** The converter's notes (`SCHEMA`, `asAnswer`) unless the options give another `answer` shape. */
export function modelRunner<T extends { readonly id: string } = Comment>(
  options: Options<T>,
): ModelRunner<T>;
export function modelRunner<T extends { readonly id: string }, A extends Answer>(
  options: Options<T, A> & { readonly answer: AnswerShape<A> },
): ModelRunner<T, A>;
export function modelRunner<T extends { readonly id: string }, A extends Answer>({
  learner,
  answer: shape = NOTES as AnswerShape<A>,
  prompt: template = PROMPT,
  keyOf: itemKey = (item) => item,
  keeps,
  writers,
  batch = BATCH,
  step = 'convert',
  cacheFile,
  callModel = true,
  log = console.log,
}: Options<T, A> & { readonly answer?: AnswerShape<A> }): ModelRunner<T, A> {
  const prompt = template
    .replaceAll('{LEARNER}', colorName(learner))
    .replaceAll('{OPPONENT}', colorName(opposite(learner)));
  const cache = answersFile<{ key: string; answer: A }>(
    cacheFile,
    (row) => row.key,
    (row) => shape.read(row.answer) !== undefined,
  );
  const keyOf = (model: AiModel, system: string, item: T) =>
    createHash('sha256')
      .update(JSON.stringify([model, system, itemKey(item)]))
      .digest('hex');

  /** The answers the file holds, by the id of the item each was for. */
  const byItem = Map.groupBy(keeps ? cache.rows() : [], ({ answer }) => answer.id);
  /** Writers whose command isn't on this machine. */
  const missing = new Set<Writer>();

  /** `group`'s answers from the first of `asked` that gives them; throws the last one's failure when none does. */
  const written = async (asked: readonly Writer[], system: string, group: readonly T[]) => {
    let failure: unknown;
    for (const writer of asked) {
      if (missing.has(writer)) continue;
      try {
        return { ...(await request(writer, system, group, shape)), writer };
      } catch (error) {
        failure = error;
        if (error instanceof MissingCommand) missing.add(writer);
        log(`${step}: ${writer.model} did not answer: ${String(error)}`);
      }
    }
    throw failure ?? new Error('no writer can be asked here');
  };

  const ask: Ask<T, A> = async (model, items, addendum = '') => {
    const system = prompt + addendum;
    const asked = writers ?? [{ model }];
    const answers = new Map<string, A>();
    const keys = new Map(items.map((item) => [item.id, keyOf(model, system, item)]));
    /** The items the file doesn't answer, by key: ones that share a key share an answer, so one is asked. */
    const asking = new Map<string, T[]>();
    const answerFromFile = (item: T) => {
      const answer = cache.get(keys.get(item.id)!)?.answer;
      if (answer) answers.set(item.id, { ...answer, id: item.id });
      return answer !== undefined;
    };
    let kept = 0;
    /** Stores an answer that still holds for the changed `item` as this version's. */
    const keepEarlier = (item: T) => {
      const earlier = byItem.get(item.id)?.find(({ answer }) => keeps!(answer, item));
      if (!earlier) return false;
      cache.add({ key: keys.get(item.id)!, answer: earlier.answer });
      kept++;
      return answerFromFile(item);
    };
    for (const item of items) {
      if (answerFromFile(item) || keepEarlier(item)) continue;
      const key = keys.get(item.id)!;
      asking.set(key, [...(asking.get(key) ?? []), item]);
    }
    const found = `${answers.size} answered from ${cacheFile}${kept ? ` (${kept} kept though the lesson around them changed)` : ''}`;
    if (!callModel) {
      log(
        `${step}: ${found}; ${items.length - answers.size} missing there, which stay as the importer left them`,
      );
      return answers;
    }
    const first = [...asking.values()].map(([item]) => item);
    const batches = chunks(first, batch);
    log(
      `${step}: ${found}, asking ${asked.map((writer) => writer.model).join(', else ')} about ${first.length} in ${batches.length} requests`,
    );
    let done = 0;
    let cost = 0;
    await pool(batches, PARALLEL, async (group) => {
      try {
        const result = await written(asked, system, group);
        cost += result.cost;
        const ids = new Set(group.map((item) => item.id));
        for (const answer of result.answers) {
          if (!ids.has(answer.id)) continue;
          const key = keys.get(answer.id)!;
          const by = result.writer.model;
          cache.add({ key, answer: by === model ? answer : { ...answer, model: by } });
          asking.get(key)!.forEach(answerFromFile);
        }
      } catch (error) {
        log(
          `${step}: a request failed, its ${group.length} items stay unanswered: ${String(error)}`,
        );
      }
      log(`${step}: ${++done}/${batches.length} requests, ${cost.toFixed(2)} USD at list price`);
    });
    return answers;
  };

  return { ask, saveUsed: cache.saveUsed };
}

/** One request: the prompt as the system prompt, the items as the message, no tools. */
async function request<A extends Answer>(
  { model, effort }: Writer,
  prompt: string,
  items: readonly unknown[],
  { schema, read }: AnswerShape<A>,
): Promise<{ answers: A[]; cost: number }> {
  const askModel = model.startsWith('claude-') ? claudeJson : codexJson;
  const { output, cost } = await askModel(model, prompt, JSON.stringify(items), schema, effort);
  const { comments: answers } = (output ?? {}) as { comments?: unknown[] };
  return { answers: (answers ?? []).flatMap((answer) => read(answer) ?? []), cost };
}

export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs `work` on every item, at most `limit` at once. */
export async function pool<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

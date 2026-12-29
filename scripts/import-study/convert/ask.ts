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
import type { AiModel, AiWriter } from '@/lesson/lesson';

import { answersFile } from '../jsonLines';

import type { Answer, AnswerShape } from './answer';
import { askWriters } from './writers';

/**
 * The models the AI steps ask: Sonnet converts, and Opus retries what the
 * checker refused. The ideas no guide gives (../explain) are asked of
 * `explain`, Fable, which wrote the first lessons' and whose name their
 * answers are stored by; `IDEA_WRITERS` (./writers.ts) write them now.
 */
export const MODELS = {
  convert: 'claude-sonnet-5-5',
  retry: 'claude-opus-5-5',
  explain: 'claude-fable-5-2',
} as const satisfies Record<string, AiModel>;

/**
 * Answers for `items` by id; an item left out could not be answered this
 * time. `addendum` goes after the prompt, for a retry that needs more
 * instructions (`REWORD`); without one, the cache keys are the same as before
 * addenda existed, so stored answers still match.
 */
export type Ask<T, A extends Answer = Answer> = (
  model: AiModel,
  items: readonly T[],
  addendum?: string,
) => Promise<Map<string, A>>;

/** Items per request unless a step sets its own: enough to share the prompt, few enough to answer carefully. */
const BATCH = 20;
/** Requests at once. */
export const PARALLEL = 4;

/** What one run of a step sets; the rest is the step's own (`Step`). */
export interface Run {
  readonly learner: Color;
  /** The lesson's answers file for the step (JSON lines), committed beside the importer. */
  readonly cacheFile: string;
  /** False answers only from the file and calls no model: other items stay unanswered. */
  readonly callModel: boolean;
}

/** What a step asks, of whom, and which stored answers it takes. */
interface Step<T, A extends Answer> {
  /** Its name in log lines. */
  readonly step: string;
  /** The system prompt, with {LEARNER} and {OPPONENT} for the sides. */
  readonly prompt: string;
  readonly answer: AnswerShape<A>;
  /**
   * What an answer is stored by, besides the model and the prompt: the whole
   * item by default, so an answer is asked again when anything in it changes.
   */
  readonly keyOf?: (item: T) => unknown;
  /**
   * Whether an answer the file holds for another version of an item (the same
   * id under another key, or under an older prompt) still answers `item`:
   * it is then used rather than asked again. By default, none does.
   */
  readonly keeps?: (answer: A, item: T) => boolean;
  /**
   * Who answers in place of the model asked, the first that can. An answer is
   * stored by the model asked and names its writer (`Answer.model`, `Answer.effort`), so
   * another choice of writers asks nothing again. By default, the model asked.
   */
  readonly writers?: readonly AiWriter[];
  /** Items per request. */
  readonly batch?: number;
  readonly log?: (message: string) => void;
}

export interface ModelRunner<T, A extends Answer = Answer> {
  /**
   * Throws where the model is called and leaves a question unanswered, keeping
   * the answers it gave, so running again goes on from there: a step that went
   * on would write a lesson without notes it has, and ask its next questions
   * beside notes a later run changes.
   */
  readonly ask: Ask<T, A>;
  /** How many of this run's questions still have no answer: the file has none, and the model wasn't called or didn't answer. */
  readonly unanswered: () => number;
  /**
   * Rewrites the answers file with only the answers this run used, so stale
   * ones don't pile up. Does nothing without the model (`callModel`), since
   * such a run can miss answers a run with it used.
   */
  readonly saveUsed: () => void;
}

/** A step's runner for one run: it answers from the run's file, and asks the model for the rest where the run calls it. */
export function modelRunner<T extends { readonly id: string }, A extends Answer>({
  learner,
  cacheFile,
  callModel,
  step,
  prompt: template,
  answer: shape,
  keyOf: itemKey = (item) => item,
  keeps = () => false,
  writers,
  batch = BATCH,
  log = console.log,
}: Run & Step<T, A>): ModelRunner<T, A> {
  const prompt = template
    .replaceAll('{LEARNER}', colorName(learner))
    .replaceAll('{OPPONENT}', colorName(opposite(learner)));
  const cache = answersFile<{ key: string; answer: A }>(
    cacheFile,
    (row) => row.key,
    (row) => shape.stored(row.answer),
  );
  /** What the file held at the start, by the id of the item each answer was for. */
  const byItem = Map.groupBy(cache.rows(), ({ answer }) => answer.id);
  /** `answer` as `item`'s: one that items share by key was stored with another's id. */
  const answerFor = (item: T, answer: A): A => ({ ...answer, id: item.id });

  /**
   * What the file answers of `items`, each stored by `keyOf`: the answer under
   * an item's key, else one for an earlier version of it that still holds
   * (`keeps`; `kept` counts them). `missing` has the others by key: ones that
   * share a key share an answer, so one is asked.
   */
  const fromFile = (items: readonly T[], keyOf: (item: T) => string) => {
    const answers = new Map<string, A>();
    const missing = new Map<string, T[]>();
    let kept = 0;
    for (const item of items) {
      const key = keyOf(item);
      const own = cache.get(key);
      const earlier = own ? undefined : byItem.get(item.id)?.find((row) => keeps(row.answer, item));
      // Read by its key, which marks it used.
      const row = own ?? (earlier && cache.get(earlier.key));
      if (!row) {
        missing.set(key, [...(missing.get(key) ?? []), item]);
        continue;
      }
      if (!own) kept++;
      answers.set(item.id, answerFor(item, row.answer));
    }
    return { answers, missing, kept };
  };

  /** The keys the file had no answer for. */
  const questions = new Set<string>();
  const ask: Ask<T, A> = async (model, items, addendum = '') => {
    const system = prompt + addendum;
    const { answers, missing, kept } = fromFile(items, (item) =>
      answerKey(model, system, itemKey(item)),
    );
    const found = `${answers.size} answered from ${cacheFile}${kept ? ` (${kept} kept from before the lesson changed around them)` : ''}`;
    for (const key of missing.keys()) questions.add(key);
    if (!callModel) {
      log(
        `${step}: ${found}; ${items.length - answers.size} missing there, which stay as the importer left them`,
      );
      return answers;
    }
    const asked = writers ?? [{ model }];
    /** The item asked about for each key, and that key by its id. */
    const first = [...missing.values()].map(([item]) => item);
    const keyOfAsked = new Map([...missing].map(([key, [item]]) => [item.id, key]));
    const batches = chunks(first, batch);
    log(
      `${step}: ${found}, asking ${asked.map((writer) => writer.model).join(', else ')} about ${first.length} in ${batches.length} requests`,
    );
    const question = { system, schema: shape.reply, read: shape.inReply };
    let done = 0;
    let cost = 0;
    await pool(batches, PARALLEL, async (group) => {
      const written = await askWriters(asked, group, question, (message) =>
        log(`${step}: ${message}`),
      ).catch((error: unknown) => {
        log(
          `${step}: a request failed, its ${group.length} items stay unanswered: ${String(error)}`,
        );
        return [];
      });
      for (const { writer, answers: given, cost: spent } of written) {
        cost += spent;
        for (const answer of given) {
          const key = keyOfAsked.get(answer.id)!;
          // Only a step with writers of its own names them: the model asked is in the key.
          const stored = writers ? { ...answer, ...writer } : answer;
          cache.add({ key, answer: stored });
          for (const item of missing.get(key)!) answers.set(item.id, answerFor(item, stored));
        }
      }
      log(
        `${step}: ${++done}/${batches.length} requests, ${cost.toFixed(2)} USD of Claude at list price`,
      );
    });
    const left = [...missing.keys()].filter((key) => !cache.get(key)).length;
    if (left > 0)
      throw new Error(
        `${step}: ${left} questions left without an answer; the others' are stored, so run this again to go on from there`,
      );
    return answers;
  };

  const unanswered = () => [...questions].filter((key) => !cache.get(key)).length;
  const saveUsed = () => {
    if (callModel) cache.saveUsed();
  };
  return { ask, unanswered, saveUsed };
}

/** What an answer is stored by: the model asked, the whole system prompt, and what `keyOf` gives for its item. */
const answerKey = (model: AiModel, system: string, item: unknown) =>
  createHash('sha256')
    .update(JSON.stringify([model, system, item]))
    .digest('hex');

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

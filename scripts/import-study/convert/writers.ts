/** Who writes an AI step's answers, and asking one of them after another. */
import type { AiWriter } from '@/lesson/lesson';

import { claudeJson } from './claude';
import { codexJson } from './codex';
import type { Schema } from './schema';

/**
 * Who writes the ideas no guide gives, the first that answers: Codex, or Opus
 * where Codex isn't set up (./codex.ts) or past its plan's limit. Graded blind on a
 * sample of 60 moves and set-ups, neither did clearly worse than Fable, at little or none of its cost.
 */
export const IDEA_WRITERS: readonly AiWriter[] = [
  { model: 'gpt-6.3-astra', effort: 'medium' },
  { model: 'claude-opus-5-6', effort: 'low' },
];

/** After this many failures in a row a writer is asked no more, while another is left to ask. */
const GIVE_UP_AFTER = 3;
/** Each writer's failures since it last answered in this run. */
const failures = new WeakMap<AiWriter, number>();

/** The command line that reaches `model`: Claude's for its own models, Codex's for the rest. */
const commandLineOf = (model: AiWriter['model']) =>
  model.startsWith('claude-') ? claudeJson : codexJson;

/** What is asked about, or answered. */
interface Identified {
  readonly id: string;
}

interface Question<A> {
  /** The system prompt. */
  readonly system: string;
  /** The JSON Schema of the output. */
  readonly schema: Schema;
  /** The usable answers in an output. */
  readonly read: (output: unknown) => readonly A[];
}

/** What one writer answered, at what cost in dollars at list price. */
interface Written<A> {
  readonly writer: AiWriter;
  readonly answers: readonly A[];
  readonly cost: number;
}

/**
 * The answers of `writers` about `items`: the first is asked about all of
 * them, and each next one about those still without an answer. Throws the last
 * one's failure when none answers anything.
 */
export async function askWriters<T extends Identified, A extends Identified>(
  writers: readonly AiWriter[],
  items: readonly T[],
  { system, schema, read }: Question<A>,
  log: (message: string) => void,
): Promise<readonly Written<A>[]> {
  const written: Written<A>[] = [];
  let left = items;
  for (const [i, writer] of writers.entries()) {
    const { model, effort } = writer;
    const next = writers.at(i + 1);
    if (next && (failures.get(writer) ?? 0) >= GIVE_UP_AFTER) continue;
    try {
      const { output, cost } = await commandLineOf(model)(
        model,
        system,
        JSON.stringify(left),
        schema,
        effort,
      );
      const asked = new Set(left.map(({ id }) => id));
      const answers = read(output).filter(({ id }) => asked.has(id));
      if (answers.length === 0) throw new Error('its reply answers nothing it was asked');
      failures.delete(writer);
      written.push({ writer, answers, cost });
      const answered = new Set(answers.map(({ id }) => id));
      left = left.filter(({ id }) => !answered.has(id));
    } catch (error) {
      // Read now: requests run side by side, and others may have settled during this one.
      failures.set(writer, (failures.get(writer) ?? 0) + 1);
      if (!next && written.length === 0) throw error;
      log(`${model} did not answer: ${String(error)}`);
    }
    if (left.length === 0) break;
    if (next) log(`asking ${next.model} about the ${left.length} of ${items.length} left`);
  }
  return written;
}

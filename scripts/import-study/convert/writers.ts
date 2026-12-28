/** Who writes an AI step's answers, and asking one of them after another. */
import type { AiModel } from '@/lesson/lesson';

import { claudeJson } from './claude';
import { codexJson } from './codex';
import type { Effort } from './command';

export interface Writer {
  readonly model: AiModel;
  /** How hard it thinks; its command line's default when absent. */
  readonly effort?: Effort;
}

/**
 * Who writes the ideas no guide gives, the first that answers: Codex, or Opus
 * where Codex isn't set up (./codex.ts) or past its plan's limit. Graded blind on 60
 * moves and set-ups, both did as well as Fable, at little or none of its cost.
 */
export const IDEA_WRITERS: readonly Writer[] = [
  { model: 'gpt-6.3-astra', effort: 'medium' },
  { model: 'claude-opus-5-6', effort: 'low' },
];

/** After this many failures in a row a writer is asked no more, while another is left to ask. */
const GIVE_UP_AFTER = 3;
/** Each model's failures since it last answered in this run. */
const failures = new Map<AiModel, number>();

/** What the first of `writers` that answered wrote, who that was, and what it cost. */
interface Written<A> {
  readonly answers: readonly A[];
  readonly model: AiModel;
  readonly cost: number;
}

/**
 * The answers of the first of `writers` that gives any, which `schema` (a
 * JSON schema) shapes and `read` takes from its output. Throws the last one's
 * failure when none does.
 */
export async function askWriters<A>(
  writers: readonly Writer[],
  system: string,
  message: string,
  schema: object,
  read: (output: unknown) => readonly A[],
  log: (message: string) => void,
): Promise<Written<A>> {
  const [{ model, effort }, ...others] = writers;
  const failed = failures.get(model) ?? 0;
  if (others.length > 0 && failed >= GIVE_UP_AFTER)
    return askWriters(others, system, message, schema, read, log);
  try {
    const askModel = model.startsWith('claude-') ? claudeJson : codexJson;
    const { output, cost } = await askModel(model, system, message, schema, effort);
    const answers = read(output);
    // Codex's cloud holds no reply to the schema.
    if (answers.length === 0) throw new Error('its reply answers nothing it was asked');
    failures.delete(model);
    return { answers, model, cost };
  } catch (error) {
    failures.set(model, failed + 1);
    if (others.length === 0) throw error;
    log(`${model} did not answer, asking ${others[0].model}: ${String(error)}`);
    return askWriters(others, system, message, schema, read, log);
  }
}

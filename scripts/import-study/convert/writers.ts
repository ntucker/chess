/** Who writes an AI step's answers, and asking one of them after another. */
import type { AiModel } from '@/lesson/lesson';

import { claudeJson } from './claude';
import { codexJson } from './codex';
import type { Effort, ModelOutput } from './command';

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

/**
 * The answer of the first of `writers` that gives one, shaped by `schema` (a
 * JSON schema), and who that was. Throws the last one's failure when none does.
 */
export async function askWriters(
  writers: readonly Writer[],
  system: string,
  message: string,
  schema: object,
  log: (message: string) => void,
): Promise<ModelOutput & { readonly model: AiModel }> {
  const [{ model, effort }, ...others] = writers;
  const failed = failures.get(model) ?? 0;
  if (others.length > 0 && failed >= GIVE_UP_AFTER)
    return askWriters(others, system, message, schema, log);
  try {
    const askModel = model.startsWith('claude-') ? claudeJson : codexJson;
    const answered = await askModel(model, system, message, schema, effort);
    failures.delete(model);
    return { ...answered, model };
  } catch (error) {
    failures.set(model, failed + 1);
    if (others.length === 0) throw error;
    log(`${model} did not answer, asking ${others[0].model}: ${String(error)}`);
    return askWriters(others, system, message, schema, log);
  }
}

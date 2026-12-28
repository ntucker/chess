import type { AiModel, AiWriter } from '@/lesson/lesson';

import type { Answer } from '../convert/answer';
import type { Ask } from '../convert/ask';

/** A note or name the app refused, and why: what a retry is told. */
export interface Refusal {
  readonly text: string;
  readonly why: string;
}

/** An item as asked again, with what was refused and why. */
type Retried<T> = T & { readonly refused?: readonly Refusal[] };

/** Who wrote `answer`, which `model` was asked for. */
const writerOf = ({ model, effort }: Answer, asked: AiModel): AiWriter =>
  model ? { model, effort } : { model: asked };

/**
 * The answers `model` is asked for about `items`, each judged by `judge` as
 * whoever wrote it; an item
 * whose answer `refusals` finds refused is asked once more with `addendum`
 * and those refusals. Its result is that second answer's, so with none it
 * has no result; its refused first result is returned apart, for a caller
 * that keeps what passed in it. Returns the results by item id, those first
 * results, and how many were asked again.
 */
export async function judgedAnswers<T extends { readonly id: string }, A extends Answer, R>(
  model: AiModel,
  items: readonly T[],
  ask: Ask<Retried<T>, A>,
  judge: (answer: A, item: T, writer: AiWriter) => R,
  refusals: (result: R) => readonly Refusal[],
  addendum: string,
): Promise<{
  readonly results: Map<string, R>;
  /** The refused first results of the items asked again, for what passed in them. */
  readonly first: ReadonlyMap<string, R>;
  readonly retried: number;
}> {
  const results = new Map<string, R>();
  const round = async (asked: readonly Retried<T>[], more?: string) => {
    const answers = await ask(model, asked, more);
    for (const item of asked) {
      const answer = answers.get(item.id);
      if (answer) results.set(item.id, judge(answer, item, writerOf(answer, model)));
    }
  };
  await round(items);
  const first = new Map<string, R>();
  const retry: Retried<T>[] = [];
  for (const item of items) {
    const result = results.get(item.id);
    const refused = result === undefined ? [] : refusals(result);
    if (refused.length === 0) continue;
    first.set(item.id, result!);
    retry.push({ ...item, refused });
  }
  for (const id of first.keys()) results.delete(id);
  if (retry.length > 0) await round(retry, addendum);
  return { results, first, retried: retry.length };
}

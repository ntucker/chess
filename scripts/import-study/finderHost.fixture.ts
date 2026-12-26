import { settledAnalysis } from '@/evaluation/evaluation';
import type { Lesson, Uci } from '@/lesson/lesson';
import type { Answers, Request, Spot } from '@/opportunity/walk';

import type { Evaluate } from './engineCheck';
import type { FinderHost } from './finderHost';
import { measureSources } from './guideSetups';
import { setupSources } from './setupSources';

/** A search where every position stands even, so no move is a blunder. */
export const evenly: Evaluate = async () => settledAnalysis({ score: 0.5, pawns: 0 });

/**
 * A host that knows `answers` once asked for them, as the importer's does
 * once it fetched them; each request it gets goes to `heard`.
 */
export function fakeHost(
  answers: Answers,
  heard: Request[] = [],
  evaluate: Evaluate = evenly,
): FinderHost {
  const asked = new Set<string>();
  const has = (kind: Request['kind'], { key }: Spot) => asked.has(`${kind} ${key}`);
  return {
    answers: {
      replies: (spot) => (has('replies', spot) ? answers.replies(spot) : undefined),
      estimate: (spot) => (has('estimate', spot) ? answers.estimate(spot) : undefined),
      analysis: (spot) =>
        has('full', spot) || has('sketch', spot) ? answers.analysis(spot) : undefined,
    },
    answer: async (requests) => {
      heard.push(...requests);
      for (const { kind, spot } of requests) asked.add(`${kind} ${spot.key}`);
    },
    evaluate,
    stop: () => {},
  };
}

/** The importer's set-up step on `lesson`, picked by `picks`: its sources, measured in their order on `hosts`. */
export const setupStep = async (
  lesson: Lesson,
  hosts: readonly FinderHost[],
  picks: readonly (readonly Uci[])[],
  options?: Parameters<typeof measureSources>[3],
) => measureSources(lesson, await setupSources(lesson, hosts, picks), hosts, options);

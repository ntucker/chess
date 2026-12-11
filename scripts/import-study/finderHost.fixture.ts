import type { Answers, Request, Spot } from '@/opportunity/walk';

import type { FinderHost } from './finderHost';

/**
 * A host that knows `answers` once asked for them, as the importer's does
 * once it fetched them; each request it gets goes to `heard`.
 */
export function fakeHost(answers: Answers, heard: Request[] = []): FinderHost {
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
    stop: () => {},
  };
}

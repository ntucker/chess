import type { ComponentProps } from 'react';

import { opposite } from '@/game/replay';

import { OpportunityGuide } from './OpportunityGuide';
import { OpportunityList } from './OpportunityList';

/** The opportunity the address opened, as its guide: what `OpportunityGuide` shows and does. */
export type OpenedOpportunity = Omit<
  ComponentProps<typeof OpportunityGuide>,
  'opponent' | 'density'
>;

/**
 * The lesson's opportunities: the list, or in its place the guide of the
 * opportunity the address opened (`opened`), where the lesson guides it.
 * Back from the guide shows the list again.
 */
export function OpportunityPanel({
  opened,
  ...list
}: ComponentProps<typeof OpportunityList> & { readonly opened?: OpenedOpportunity }) {
  return opened ? (
    // Another guide opened from this one mounts afresh, so it too draws before its families: opening
    // it is a navigation in a transition, where `useDeferredValue` defers only what mounts.
    <OpportunityGuide
      key={opened.guide.key}
      {...opened}
      opponent={opposite(list.lesson.side)}
      density={list.density}
    />
  ) : (
    <OpportunityList {...list} />
  );
}

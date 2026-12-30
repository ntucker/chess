import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { TWO_COLUMNS } from '@/theme/sideBySide';
import { themes } from '@/theme/theme';

import type { LessonScreenModel } from '../useLessonScreen';

import { WideLesson } from './WideLesson';

// The blocks are stood in for: these tests are about which column shows, not
// about what each draws.
jest.mock('../CandidateList', () => ({ CandidateList: () => 'moves', comfortableFloor: () => 0 }));
jest.mock('../CueCards', () => ({ CueCard: () => null, OpportunityCard: () => null }));
jest.mock('../TrapCard', () => ({ TrapCard: () => null }));
jest.mock('../IdeaCard', () => ({ IdeaCard: () => 'idea' }));
let mockOnOpen: ((line: unknown, key: unknown) => void) | undefined;
let mockShown: boolean | undefined;
jest.mock('../OpportunityList', () => ({
  OpportunityPlaceholder: () => 'placeholder',
}));
jest.mock('../OpportunityPanel', () => ({
  OpportunityPanel: ({ onOpen, shown }: { onOpen: typeof mockOnOpen; shown: boolean }) => {
    mockOnOpen = onOpen;
    mockShown = shown;
    return 'opportunities';
  },
}));
jest.mock('./LessonHeadline', () => ({ LessonHeadline: () => null }));
jest.mock('@/components/Scoresheet', () => ({
  Scoresheet: () => 'scoresheet',
  ScoresheetTitle: () => null,
}));
jest.mock('@/components/Stage', () => ({
  PROGRAM_ABOVE: { height: 40, gap: 12 },
}));
jest.mock('@/components/Icon', () => ({ Icon: () => null }));
jest.mock('@/components/GameLink', () => ({ GameLink: () => null }));
jest.mock('@/components/ShareLink', () => ({ ShareLink: () => null }));
jest.mock('@/components/ReviewLinks', () => ({ ScoresheetReview: () => null }));

const opportunities = (guide?: string) => ({
  opened: guide ? { guide: { key: guide } } : undefined,
  onOpen: () => {},
});
const model = (guide?: string) =>
  ({
    moves: {},
    status: { news: 'none' },
    headline: { title: 'Your move.', detail: 'Play here.' },
    settings: { mode: 'explore' },
    idea: {},
    share: {},
    review: { button: {} },
    scoresheet: {},
    onLeave: () => {},
    opportunities: opportunities(guide),
  }) as unknown as LessonScreenModel;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  mockOnOpen = undefined;
});

const render = (lesson: LessonScreenModel) =>
  act(() =>
    root.render(
      <SilkProvider theme={themes.dark}>
        <WideLesson model={lesson} />
      </SilkProvider>,
    ),
  );

/**
 * Lays the panel out `width` px wide, calling its onLayout as
 * react-native-web does (its `useElementLayout` keeps the handler on the element).
 */
function layOut(width: number) {
  const panel = [...host.querySelectorAll('*')].find(
    (element) => '__reactLayoutHandler' in element,
  ) as unknown as { __reactLayoutHandler: (event: object) => void };
  act(() =>
    panel.__reactLayoutHandler({ nativeEvent: { layout: { x: 0, y: 0, width, height: 600 } } }),
  );
}

/** The column whose text starts with `text`, and whether it shows. */
const shows = (text: string) => {
  const column = [...host.querySelectorAll<HTMLElement>('div')]
    .filter((element) => element.textContent?.startsWith(text))
    .at(-1)!;
  for (let element: HTMLElement | null = column; element; element = element.parentElement) {
    if (getComputedStyle(element).display === 'none') return false;
  }
  return true;
};
const tab = (name: string) =>
  [...host.querySelectorAll('[role="tab"]')].find((element) => element.textContent === name)!;

describe('WideLesson', () => {
  it('shows the opportunities beside the lesson where the panel has room, with no tabs', () => {
    render(model());
    layOut(800);
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(shows('moves')).toBe(true);
    expect(shows('opportunities')).toBe(true);
  });

  it('shows two columns from the width they need, and tabs short of it', () => {
    render(model());
    layOut(TWO_COLUMNS.least - 1);
    expect(host.querySelector('[role="tablist"]')).not.toBeNull();
    expect(shows('opportunities')).toBe(false);
    expect(mockShown).toBe(false);
    layOut(TWO_COLUMNS.least);
    expect(mockShown).toBe(true);
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(shows('moves')).toBe(true);
    expect(shows('opportunities')).toBe(true);
  });

  it('puts the opportunities under a tab in a narrower panel', () => {
    render(model());
    layOut(500);
    expect(tab('Next move').getAttribute('aria-selected')).toBe('true');
    expect(shows('moves')).toBe(true);
    expect(shows('opportunities')).toBe(false);
    act(() => (tab('Opportunities') as HTMLElement).click());
    expect(shows('moves')).toBe(false);
    expect(shows('opportunities')).toBe(true);
  });

  it("shows the opportunities' tab for a guide opening, and the next move for a row played", () => {
    render(model());
    layOut(500);
    render(model('guide'));
    expect(tab('Opportunities').getAttribute('aria-selected')).toBe('true');
    act(() => mockOnOpen!(undefined, undefined));
    expect(tab('Next move').getAttribute('aria-selected')).toBe('true');
  });

  it("starts on the opportunities' tab for a guide open from the address", () => {
    render(model('guide'));
    layOut(500);
    expect(tab('Opportunities').getAttribute('aria-selected')).toBe('true');
    expect(shows('opportunities')).toBe(true);
  });

  it('keeps the place of missing opportunities where their column has room', () => {
    render({ ...model(), opportunities: null } as LessonScreenModel);
    layOut(800);
    expect(host.textContent).toContain('placeholder');
    expect(host.querySelector('[role="tablist"]')).toBeNull();
  });

  it('adds no tab for opportunities that are missing', () => {
    render({ ...model(), opportunities: null } as LessonScreenModel);
    layOut(500);
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(host.textContent).not.toContain('placeholder');
  });

  it("draws a headline that is all news as a line, its detail in a tip, and not one that isn't", () => {
    const told = (status: object) => {
      render({
        ...model(),
        status,
        headline: { title: 'Line complete.', detail: 'A clean run.' },
      } as LessonScreenModel);
      layOut(800);
      return [...host.querySelectorAll('[aria-hidden="true"]')].some(
        (element) => element.textContent === 'Line completeA clean run.',
      );
    };
    expect(told({})).toBe(true);
    expect(told({ news: 'none' })).toBe(false);
  });
});

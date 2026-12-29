// Renders Silk, which ships ES modules: the web project's transformIgnorePatterns
// (package.json) lets @reactive through Babel for it.
import { describe, expect, it, jest } from '@jest/globals';
import { SilkProvider } from '@reactive/silk-native';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { keyAfter, readShippedLesson, uciLine } from '@/lesson/lesson.fixture';
import {
  type GuideReply,
  guidePlace,
  guideRowPreview,
  opportunityGuide,
} from '@/lesson/opportunityGuide';
import { lineKeys } from '@/lesson/select';
import { BC5 } from '@/lesson/opportunityGuide.fixture';
import { rowFamily } from '@/opportunity/families';
import { personLesson } from '@/profile/lesson';
import { game, NED } from '@/profile/profile.fixture';
import type { Mark } from '@/progress/progress';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { themes } from '@/theme/theme';

import { hidden } from '../hidden.fixture';
import { type OpenedOpportunity, OpportunityGuide } from './OpportunityGuide';
import { pointer, press } from './pointing.fixture';

// Its font needs Expo's asset registry too.
jest.mock('@/components/Icon', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return { Icon: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) };
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** What Explore shows of the guide. */
type Props = Extract<OpenedOpportunity, { shown: 'all' }>;
/** What Practice shows of it. */
type Practiced = Extract<OpenedOpportunity, { shown: 'branches' }>;

/** The Stafford as shipped, its set-ups storing their lines. */
const STAFFORD = readShippedLesson('stafford');
/** The 1400 band. */
const BAND = 2;
/** 5.d3 Bc5's set-up, opened in `BAND`. */
const KEY = keyAfter(...BC5);
const GUIDE = opportunityGuide(STAFFORD, KEY, BAND)!;
/** 6.Bg5, a mistake Black punishes with 6...Nxe4, and the lines after it. */
const BG5_REPLY = GUIDE.replies.find(({ move }) => move.san === 'Bg5')!;
/** 6.Bg5's row. */
const BG5 = guideRowPreview(GUIDE, BG5_REPLY);
/** "Get there"'s row. */
const GET_THERE = guideRowPreview(GUIDE);
/** Where the board is in the guide after `sans` from the start. */
const placeAfter = (...sans: string[]) => guidePlace(GUIDE, lineKeys(uciLine(...sans)));
const AT_SETUP = placeAfter(...BC5);
const NO_MARKS = new Map<string, Mark>();
/** The guide in Explore, its rows without families. */
const EXPLORE: Omit<Props, 'onBack'> = {
  shown: 'all',
  guide: GUIDE,
  meters: {},
  place: AT_SETUP,
  marks: NO_MARKS,
  familyOf: () => undefined,
  onJump: () => {},
  onPreview: () => {},
  onPreviewEnd: () => {},
};

/**
 * Mounts the guide in the page, where React Native Web listens for presses
 * and focus can go: `show` renders it as Explore does, with `props`, or as
 * Practice does, with its `shown` and `replies`, again on each call.
 */
function mount() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  return {
    host,
    show: (
      props:
        | Partial<Props>
        | (Pick<Practiced, 'shown' | 'replies'> & Partial<Pick<Practiced, 'noTrap'>>),
    ) =>
      act(() =>
        root.render(
          <SilkProvider theme={themes.dark}>
            <SettingsProvider>
              <OpportunityGuide
                opponent="white"
                density="comfortable"
                onBack={() => {}}
                {...(props.shown === 'branches'
                  ? { guide: { key: KEY, entering: GUIDE.entering }, noTrap: false, ...props }
                  : { ...EXPLORE, ...props })}
              />
            </SettingsProvider>
          </SilkProvider>,
        ),
      ),
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** Renders the guide with `props`, hands its host to `inside`, then unmounts it. */
function render(
  props: Parameters<ReturnType<typeof mount>['show']>[0],
  inside: (host: HTMLElement) => void = () => {},
) {
  const guide = mount();
  guide.show(props);
  inside(guide.host);
  guide.unmount();
}

/** The button of the guide's row whose label starts with `label`: what the keyboard and screen readers reach. */
const buttonIn = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll<HTMLElement>('[role="button"]')].find((row) =>
    row.getAttribute('aria-label')?.startsWith(label),
  );
/** The row itself, which takes the pointer, its button and contents inside. */
const rowIn = (host: HTMLElement, label: string) => buttonIn(host, label)?.parentElement!;

describe('OpportunityGuide (plan, piece 7)', () => {
  it('previews a row while a mouse or focus is in the tree, but not under a moving finger', () => {
    const onPreview = jest.fn<Props['onPreview']>();
    const onPreviewEnd = jest.fn<() => void>();
    const outside = document.body.appendChild(document.createElement('button'));
    render({ onPreview, onPreviewEnd }, (host) => {
      const bg5 = rowIn(host, '6.Bg5');
      pointer(bg5, 'pointermove', 'touch');
      expect(onPreview).not.toHaveBeenCalled();
      pointer(bg5, 'pointermove', 'mouse');
      pointer(rowIn(host, 'Get there'), 'pointermove', 'mouse');
      // The mouse leaving the row for the page leaves the tree too.
      pointer(bg5, 'pointerout', 'mouse');
      act(() => buttonIn(host, '6.Bg5')!.focus());
      act(() => outside.focus());
    });
    outside.remove();
    expect(onPreview.mock.calls).toEqual([[BG5], [GET_THERE], [BG5]]);
    expect(onPreviewEnd).toHaveBeenCalledTimes(2);
  });

  it('says whose replies its percentages are, where the person played against has no game', () => {
    const tips = (props: Partial<Props>) => {
      let html = '';
      render({ person: { name: 'Ned' }, ...props }, (host) => void (html = host.innerHTML));
      return html;
    };
    expect(tips({})).toContain('of other players');
    expect(tips({ source: NED })).toContain('Maia 1500');
    expect(tips({ source: NED })).not.toContain('of other players');
  });

  it('previews a held row while another row is previewed', () => {
    jest.useFakeTimers();
    const onPreview = jest.fn<Props['onPreview']>();
    render({ previewed: GET_THERE, onPreview }, (host) => {
      const bg5 = rowIn(host, '6.Bg5');
      press(bg5, 'mousedown');
      act(() => jest.advanceTimersByTime(1000));
      press(bg5, 'mouseup');
    });
    jest.useRealTimers();
    expect(onPreview.mock.calls).toEqual([[BG5]]);
  });

  it('keeps a previewed row up under a hold, as a resting mouse leaves it', () => {
    jest.useFakeTimers();
    const onPreview = jest.fn<Props['onPreview']>();
    const onPreviewEnd = jest.fn<() => void>();
    render({ previewed: BG5, onPreview, onPreviewEnd }, (host) => {
      const bg5 = rowIn(host, '6.Bg5');
      press(bg5, 'mousedown');
      act(() => jest.advanceTimersByTime(1000));
      press(bg5, 'mouseup');
      expect(onPreviewEnd).not.toHaveBeenCalled();
    });
    jest.useRealTimers();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it('previews a held row until the finger lifts, and jumps nowhere', () => {
    jest.useFakeTimers();
    const onJump = jest.fn<Props['onJump']>();
    const onPreview = jest.fn<Props['onPreview']>();
    const onPreviewEnd = jest.fn<() => void>();
    render({ onJump, onPreview, onPreviewEnd }, (host) => {
      const bg5 = rowIn(host, '6.Bg5');
      press(bg5, 'mousedown');
      act(() => jest.advanceTimersByTime(1000));
      expect(onPreview.mock.calls).toEqual([[BG5]]);
      expect(onPreviewEnd).not.toHaveBeenCalled();
      press(bg5, 'mouseup');
    });
    jest.useRealTimers();
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
    expect(onJump).not.toHaveBeenCalled();
  });

  it('ends its preview when it closes while previewing one of its rows, even in a folded branch', () => {
    const onPreviewEnd = jest.fn<() => void>();
    const previewed = guideRowPreview(GUIDE, BG5_REPLY.replies[0]);
    render({ previewed, onPreviewEnd }, (host) => {
      act(() => host.querySelector<HTMLElement>('[aria-label="Lines after Bg5"]')!.click());
      expect(onPreviewEnd).not.toHaveBeenCalled();
    });
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
  });

  it("ends a preview none of its rows shows any more when it closes, as a measure's rows change", () => {
    const onPreviewEnd = jest.fn<() => void>();
    // Bg5's row as it was before the measure gave it its answer.
    const previewed = { ...BG5, answer: undefined };
    render({ previewed, onPreviewEnd });
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
  });

  it('ends nothing when it closes previewing nothing', () => {
    const onPreviewEnd = jest.fn<() => void>();
    render({ onPreviewEnd });
    expect(onPreviewEnd).not.toHaveBeenCalled();
  });

  it('counts the games of the person played against, and flags a mistake they made once', () => {
    const games = [
      game('white', ...BC5, 'Bg5'),
      game('white', ...BC5, 'Be2'),
      game('white', ...BC5, 'Be2'),
    ];
    const guide = opportunityGuide(personLesson(STAFFORD, games), KEY, BAND)!;
    render({ guide }, (host) => {
      const once = rowIn(host, '6.Bg5');
      expect(once.textContent).toContain('1/3');
      expect(once.querySelector('[data-icon="help-circle-outline"]')).not.toBeNull();
      expect(buttonIn(host, '6.Bg5')!.getAttribute('aria-label')).toContain(
        '1 of their 3 counted games, may not repeat it',
      );
      const twice = rowIn(host, '6.Be2');
      expect(twice.textContent).toContain('2/3');
      expect(twice.querySelector('[data-icon="help-circle-outline"]')).toBeNull();
    });
  });

  it('unfolds a branch with its chevron', () => {
    render({}, (host) => {
      const fold = host.querySelector<HTMLElement>('[aria-label="Lines after Bg5"]')!;
      expect(fold.getAttribute('aria-expanded')).toBe('false');
      act(() => fold.click());
      expect(fold.getAttribute('aria-expanded')).toBe('true');
    });
  });
});

describe('OpportunityGuide, stepping through a trap family (trap-families, piece C)', () => {
  const FAMILY_OF = (reply: GuideReply) => rowFamily(STAFFORD, BAND, GUIDE, reply);
  // 6.Nc3 Ng4, a trap two other boards hold as well.
  const NC3 = GUIDE.replies.find(({ move }) => move.san === 'Nc3')!;
  const { boards } = FAMILY_OF(NC3)!;
  /** The chip in 6.Nc3's row. */
  const chipIn = (host: HTMLElement) =>
    rowIn(host, '6.Nc3').querySelector<HTMLElement>('[aria-label^="Same trap on"]')!;

  it("steps the board through a mistake's family from its chip, back round to its own, and jumps nowhere", () => {
    const onPreview = jest.fn<Props['onPreview']>();
    const onJump = jest.fn<Props['onJump']>();
    const guide = mount();
    for (const previewed of [undefined, boards[1], boards.at(-1)]) {
      guide.show({ familyOf: FAMILY_OF, previewed, onPreview, onJump });
      act(() => chipIn(guide.host).click());
    }
    guide.unmount();
    expect(onPreview.mock.calls).toEqual([[boards[1]], [boards[2]], [boards[0]]]);
    expect(onJump).not.toHaveBeenCalled();
  });

  it('holds no button inside another, and jumps once from the row, its moves or its button', () => {
    const onJump = jest.fn<Props['onJump']>();
    render({ familyOf: FAMILY_OF, onJump }, (host) => {
      const control = ':is(button, a, [role="button"])';
      expect(host.querySelector(`${control} ${control}`)).toBeNull();
      const row = rowIn(host, '6.Nc3');
      const moves = [...row.querySelectorAll<HTMLElement>('[aria-hidden]')].find(
        ({ textContent }) => textContent?.startsWith('6.Nc3'),
      )!;
      for (const part of [row, moves, buttonIn(host, '6.Nc3')!]) {
        onJump.mockClear();
        act(() => part.click());
        expect(onJump.mock.calls).toEqual([[NC3.path]]);
      }
    });
  });

  it("hands a focus on the row itself, as a click gives it, to its button, and leaves its chip's", () => {
    render({ familyOf: FAMILY_OF }, (host) => {
      act(() => rowIn(host, '6.Nc3').focus());
      expect(document.activeElement).toBe(buttonIn(host, '6.Nc3'));
      act(() => chipIn(host).focus());
      expect(document.activeElement).toBe(chipIn(host));
    });
  });

  it('says how many boards share the trap, and which one the board shows', () => {
    render({ familyOf: FAMILY_OF }, (host) =>
      expect(chipIn(host).getAttribute('aria-label')).toBe(`Same trap on ${boards.length} boards`),
    );
    render({ familyOf: FAMILY_OF, previewed: boards[2] }, (host) =>
      expect(chipIn(host).getAttribute('aria-label')).toBe(
        `Same trap on ${boards.length} boards, board 3 shown`,
      ),
    );
  });

  it('keeps its step while the mouse moves on its row, and leaves it for another row', () => {
    const onPreview = jest.fn<Props['onPreview']>();
    const onPreviewEnd = jest.fn<() => void>();
    render({ familyOf: FAMILY_OF, previewed: boards[1], onPreview, onPreviewEnd }, (host) => {
      pointer(rowIn(host, '6.Nc3'), 'pointermove', 'mouse');
      expect(onPreview).not.toHaveBeenCalled();
      pointer(rowIn(host, 'Get there'), 'pointermove', 'mouse');
    });
    expect(onPreview.mock.calls).toEqual([[GET_THERE]]);
    // Its row claims the step, so closing ends it.
    expect(onPreviewEnd).toHaveBeenCalledTimes(1);
  });

  /** Shows the guide in `mounted` with families: whether its rows are drawn by the time one is asked for. */
  const drawsFirst = (mounted: ReturnType<typeof mount>) => {
    let drawn: boolean | undefined;
    mounted.show({
      familyOf: (reply) => {
        drawn ??= !!rowIn(mounted.host, 'Get there');
        return FAMILY_OF(reply);
      },
    });
    return drawn;
  };

  it('draws a guide before asking for its families, which can take a big lesson a moment', () => {
    const mounted = mount();
    expect(drawsFirst(mounted)).toBe(true);
    expect(chipIn(mounted.host)).not.toBeNull();
    mounted.unmount();
  });

  it('draws the guide before its families as Practice gives way to Explore', () => {
    const mounted = mount();
    mounted.show({ shown: 'branches', replies: [NC3] });
    expect(drawsFirst(mounted)).toBe(true);
    mounted.unmount();
  });

  it('shows no chip on a row without a family', () => {
    render({}, (host) => expect(chipIn(host)).toBeNull());
  });
});

describe('OpportunityGuide, played move by move', () => {
  /** 6.Bg5 Nxe4 7.Bxd8, a row under 6.Bg5's. */
  const BXD8 = '7.Bxd8';

  it("folds every branch until the board plays through it, as the book's lines do", () => {
    render({}, (host) => {
      expect(hidden(rowIn(host, '6.Bg5'))).toBe(false);
      // A branch never opened isn't drawn at all.
      expect(rowIn(host, BXD8)).toBeUndefined();
    });
    render({ place: placeAfter(...BC5, 'Bg5', 'Nxe4') }, (host) => {
      expect(hidden(rowIn(host, BXD8))).toBe(false);
    });
  });

  it('opens a branch as the board plays through it, and folds it as the board steps back', () => {
    const guide = mount();
    guide.show({});
    const fold = guide.host.querySelector<HTMLElement>('[aria-label="Lines after Bg5"]')!;
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    guide.show({ place: placeAfter(...BC5, 'Bg5', 'Nxe4') });
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(hidden(rowIn(guide.host, BXD8))).toBe(false);
    guide.show({});
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    // Once drawn, a folded branch's rows stay, only hidden.
    expect(hidden(rowIn(guide.host, BXD8))).toBe(true);
    guide.unmount();
  });

  it('marks the row being played from the opponent\'s move on, and "Get there" from the entering move\'s', () => {
    const marked = (host: HTMLElement) =>
      [...host.querySelectorAll('[role="button"]')]
        .filter((row) => row.getAttribute('aria-label')?.endsWith('where the board is'))
        .map((row) => row.getAttribute('aria-label')!.split(',')[0]);
    render({ place: placeAfter(...BC5, 'Bg5') }, (host) => expect(marked(host)).toEqual(['6.Bg5']));
    render({ place: placeAfter(...BC5, 'Bg5', 'Nxe4') }, (host) =>
      expect(marked(host)).toEqual(['6.Bg5']),
    );
    render({ place: placeAfter(...BC5.slice(0, -1)) }, (host) =>
      expect(marked(host)).toEqual(['Get there']),
    );
  });
});

describe('OpportunityGuide, in Practice (plan, piece 9)', () => {
  const h3 = GUIDE.replies.find(({ move }) => move.san === 'h3')!;
  const marks = new Map<string, Mark>([[h3.id, 'passed']]);
  const branches = GUIDE.replies
    .filter(({ move }) => move.san !== 'Nc3')
    .map(({ id, move, share }) => ({ id, move, share, mark: marks.get(id) }));
  const METERS = { share: 0.77 };

  it("lists the branches to pass with their marks, and none of the learner's answers", () => {
    render({ shown: 'branches', replies: branches }, (host) => {
      const labels = [...host.querySelectorAll('[aria-label]')].map((row) =>
        row.getAttribute('aria-label'),
      );
      expect(labels).toContainEqual(
        expect.stringMatching(/^6\.h3, played in \d+% of games, passed in Practice$/),
      );
      expect(labels).toContainEqual(expect.stringMatching(/^6\.Bg5, played in \d+% of games$/));
      const text = host.textContent ?? '';
      expect(text).not.toMatch(/Nxe4|Bxf2|Get there|Nc3/);
      // Nothing to press: a row would play the learner's answer for them.
      expect(rowIn(host, '6.Bg5')).toBeUndefined();
      // Its name, meters and idea give the trap away, so the title is its entering move.
      expect(text).toContain('5…Bc5');
      expect(text).not.toContain(GUIDE.name!);
      expect(text).not.toContain(GUIDE.idea!.text);
      expect(host.querySelector('[role="progressbar"]')).toBeNull();
      expect(host.querySelector('[role="heading"]')?.getAttribute('aria-label')).toBe(
        'Opportunity, 5…Bc5',
      );
    });
  });

  it("draws a passed branch's mark, and keeps its column in every row only then", () => {
    /** 6.Bg5's row, which has no mark, and the marks drawn. */
    const drawn = (replies: typeof branches) => {
      const guide = mount();
      guide.show({ shown: 'branches', replies });
      const shown = {
        marks: guide.host.querySelectorAll('[data-icon="checkmark-circle"]').length,
        bg5: guide.host.querySelector('[aria-label^="6.Bg5"]')!.querySelectorAll('*').length,
      };
      guide.unmount();
      return shown;
    };
    const marked = drawn(branches);
    const unmarked = drawn(branches.map((reply) => ({ ...reply, mark: undefined })));
    expect([marked.marks, unmarked.marks]).toEqual([1, 0]);
    expect(marked.bg5).toBe(unmarked.bg5 + 1);
  });

  it('shows its name, meters and idea outside Practice', () => {
    render({ meters: METERS }, (host) => {
      const text = host.textContent ?? '';
      expect(text).toContain(GUIDE.name!);
      expect(text).toContain('77%');
      expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
      expect(text).toContain(GUIDE.idea!.text);
      expect(text).toContain('Name and idea generated by');
    });
    // Named by another writer than its idea's.
    const namedBy = { model: 'claude-opus-5-6', effort: 'low' } as const;
    render({ guide: { ...GUIDE, namedBy } }, (host) => {
      expect(host.textContent).toContain('Name generated by Claude Opus 5.6 at low effort.');
      expect(host.textContent).toContain('Idea generated by');
    });
  });

  it('marks and says that its meters rest on a single game', () => {
    const doubt = 'Rests on a move they played in only one of the games counted';
    const header = (props: Partial<Props>) => {
      let said = '';
      render({ meters: METERS, ...props }, (host) => {
        const heading = host.querySelector('[role="heading"]')!;
        said = heading.getAttribute('aria-label')!;
        // The mark's tip, which the page holds: beside the heading, whose label hides what is in it.
        expect(host.textContent!.includes(doubt)).toBe(said.includes(doubt));
        expect(heading.textContent).not.toContain(doubt);
      });
      return said;
    };
    expect(header({ doubt: 'restsOnce' })).toContain(doubt);
    expect(header({})).not.toContain(doubt);
  });

  it('says a set-up its measure found no trap in is none, in either mode', () => {
    const NO_TRAP = 'No trap found on a closer look.';
    for (const props of [
      { guide: { ...GUIDE, replies: [], cause: undefined } },
      { shown: 'branches', replies: [], noTrap: true },
    ] as const)
      render(props, (host) => {
        expect(host.textContent).toContain(NO_TRAP);
      });
    render({ guide: { ...GUIDE, cause: undefined } }, (host) => {
      expect(host.textContent).toContain(NO_TRAP);
      expect(host.textContent).toContain(GUIDE.replies[0].move.san);
    });
    render({}, (host) => expect(host.textContent).not.toContain(NO_TRAP));
  });

  it("marks the tree's rows outside Practice too", () => {
    render({ marks }, (host) => {
      expect(buttonIn(host, '6.h3')!.getAttribute('aria-label')).toMatch(/passed in Practice/);
    });
  });
});

import { describe, expect, it } from '@jest/globals';

import { type Lesson, MAX_SETUP_NAME_WORDS } from '@/lesson/lesson';
import { keyAfter, readShippedLesson } from '@/lesson/lesson.fixture';
import { BC5 } from '@/lesson/opportunityGuide.fixture';

import type { AnswerIdea } from '../convert/answer';
import { MODELS, type Ask } from '../convert/ask';
import { FIND_BAND } from '../finderHost';
import { SETUP_EXPLAIN, SETUP_REFUSED } from './prompt';
import { withoutIdeas } from '.';
import { explainSetups, judgedSetup, setupItems, type SetupAnswer, type SetupItem } from './setups';

/** Shipped Stafford without the names and ideas this step writes. */
const STAFFORD: Lesson = (() => {
  const shipped = readShippedLesson('stafford');
  const positions = Object.fromEntries(
    Object.entries(shipped.positions).map(([key, entry]) => {
      if (!entry.setup) return [key, entry];
      const { name: _, namedBy: __, idea: ___, ...setup } = entry.setup;
      return [key, { ...entry, setup }];
    }),
  );
  return { ...shipped, positions };
})();

/** The model the explain step asks. */
const FABLE = { model: MODELS.explain };

/** Black's bishop on c5 aims at f2, which only White's king guards. */
const AIMS_F2: AnswerIdea = { type: 'purpose', from: 'c5', relation: 'attacks', targets: ['f2'] };
const IDEA = 'If White pins your knight, take the e4 pawn: giving up your queen mates.';

const answer = (name: string, text = IDEA, ideas: AnswerIdea[] = [AIMS_F2]): SetupAnswer => ({
  id: 'x',
  name,
  notes: text ? [{ about: 'move', text, ideas }] : [],
});

/** How many set-ups have a guide, each asked about. */
const ASKED = setupItems(STAFFORD).length;

const itemAt = (sans: string[]) =>
  setupItems(STAFFORD).find(({ key }) => key === keyAfter(...sans))!.item;

it("tells the model the rating band its replies' shares are counted at", () => {
  expect(SETUP_EXPLAIN).toContain(`rated about ${FIND_BAND} play it`);
});

it('asks the model for a name as long as the lesson check allows', () => {
  expect(SETUP_EXPLAIN).toContain(`name: 2 to ${MAX_SETUP_NAME_WORDS} plain words`);
});

describe('setupItems', () => {
  it("reads each set-up's guide: the replies most played at 1400 first, each mistake's line to its end", () => {
    expect(ASKED).toBeGreaterThan(0);
    const item = itemAt(BC5);
    expect(item.move).toBe('Bc5');
    expect(item.line).toBe('1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.d3 Bc5');
    expect(item.replies[0]).toMatchObject({ move: 'Be2', best: true, mistake: false });
    expect(item.replies.find(({ move }) => move === 'Bg5')).toMatchObject({
      mistake: true,
      share: '15%',
      line: '6.Bg5 Nxe4 7.Bxd8 Bxf2+',
      ends: 'mate',
    });
    // The note the lesson shows with 5…Bc5, which the idea must not repeat.
    expect(item.notesHere).toHaveLength(1);
  });
});

describe('judgedSetup', () => {
  const item = itemAt(BC5);

  it('keeps a plain name and a true idea, crediting the model', () => {
    expect(judgedSetup(answer('Pin that backfires'), item, FABLE)).toEqual({
      name: 'Pin that backfires',
      idea: {
        text: IDEA,
        generated: true,
        ...FABLE,
        ideas: [{ type: 'purpose', from: 'c5', relation: 'attacks', targets: ['f2'] }],
      },
      writer: FABLE,
      refused: [],
    });
  });

  it('refuses a name in notation or with a verdict, and an idea false on the set-up’s board, each apart', () => {
    const noted = judgedSetup(answer('The Bg5 pin backfires'), item, FABLE);
    expect(noted.name).toBeUndefined();
    expect(noted.idea).toBeDefined();
    expect(noted.refused).toEqual([
      { text: 'The Bg5 pin backfires', why: 'its name names a move in notation' },
    ]);
    expect(judgedSetup(answer('Better endgame for you'), item, FABLE).refused).toEqual([
      { text: 'Better endgame for you', why: 'its name says who is better' },
    ]);
    // The knight on f6 doesn't aim at f2.
    const wrong = { ...AIMS_F2, from: 'f6' } as const;
    const drawn = judgedSetup(answer('Pin that backfires', IDEA, [wrong]), item, FABLE);
    expect(drawn.name).toBe('Pin that backfires');
    expect(drawn.idea).toBeUndefined();
    expect(drawn.refused).toHaveLength(1);
  });

  it("weighs a claimed win against the set-up's best defence", () => {
    // After 6.Be2, the best defence, Black has won nothing back.
    const claim = 'Your bishop wins the f2 pawn back with check.';
    expect(judgedSetup(answer('Bishop on f2', claim), item, FABLE).refused).toEqual([
      expect.objectContaining({ text: claim }),
    ]);
  });
});

describe('explainSetups', () => {
  it('writes the name and idea on each set-up, asking again once after a refusal', async () => {
    const calls: { items: readonly SetupItem[]; addendum?: string }[] = [];
    const ask: Ask<SetupItem, SetupAnswer> = async (_model, items, addendum) => {
      calls.push({ items, addendum });
      return new Map(
        items.map((each) => {
          const name = each.refused ? 'Pin that backfires' : 'The Bg5 pin backfires';
          return [each.id, { ...answer(name, each.move === 'Bc5' ? IDEA : ''), id: each.id }];
        }),
      );
    };
    const { lesson, report } = await explainSetups(STAFFORD, ask);
    expect(calls.map(({ items, addendum }) => [items.length, addendum])).toEqual([
      [ASKED, undefined],
      [ASKED, SETUP_REFUSED],
    ]);
    const setup = lesson.positions[keyAfter(...BC5)].setup!;
    expect(setup.name).toBe('Pin that backfires');
    expect(setup.idea?.text).toBe(IDEA);
    // Its idea credits the writer of both; a set-up without one names it.
    expect(setup.namedBy).toBeUndefined();
    const bare = Object.values(lesson.positions).filter(
      (each) => each.setup?.name && !each.setup.idea,
    );
    expect(bare.length).toBeGreaterThan(0);
    expect(bare.map((each) => each.setup?.namedBy?.model)).toEqual(
      bare.map(() => 'claude-fable-5-2'),
    );
    expect(report).toMatchObject({
      asked: ASKED,
      named: ASKED,
      retried: ASKED,
      refused: [],
      unanswered: 0,
    });
  });

  it("keeps what passed in a refused first answer where the retry's doesn't, each credited to its writer", async () => {
    const OPUS = { model: 'claude-opus-5-6', effort: 'low' } as const;
    const CODEX = { model: 'gpt-6.3-astra', effort: 'medium' } as const;
    // First a refused name with a true idea, then a good name with no idea.
    const ask: Ask<SetupItem, SetupAnswer> = async (_model, items) =>
      new Map(
        items.map((each) => [
          each.id,
          {
            ...(each.refused
              ? { ...answer('Pin that backfires', ''), ...OPUS }
              : { ...answer('Bg5 pin'), ...CODEX }),
            id: each.id,
          },
        ]),
      );
    const { lesson, report } = await explainSetups(STAFFORD, ask);
    const setup = lesson.positions[keyAfter(...BC5)].setup!;
    expect(setup).toMatchObject({
      name: 'Pin that backfires',
      namedBy: OPUS,
      idea: { text: IDEA, ...CODEX },
    });
    // The report counts what the lesson keeps, the first answer's idea included.
    const kept = Object.values(lesson.positions).filter((each) => each.setup?.idea);
    expect(report).toMatchObject({ named: ASKED, explained: kept.length });
    expect(kept.length).toBeGreaterThan(0);
  });

  it('writes a set-up the same again, whatever it held before', async () => {
    const ask: Ask<SetupItem, SetupAnswer> = async (_model, items) =>
      new Map(items.map(({ id }) => [id, { ...answer('Pin that backfires'), id }]));
    const { lesson } = await explainSetups(STAFFORD, ask);
    const key = keyAfter(...BC5);
    const { name: _, ...setup } = lesson.positions[key].setup!;
    const ideaOnly = {
      ...lesson,
      positions: { ...lesson.positions, [key]: { ...lesson.positions[key], setup } },
    };
    const again = await explainSetups(withoutIdeas(ideaOnly), ask);
    const written = ({ positions }: Lesson) => JSON.stringify(positions[key].setup);
    expect(written(again.lesson)).toBe(written(lesson));
  });

  it('leaves a set-up as it was when the model has no answer', async () => {
    const { lesson, report } = await explainSetups(STAFFORD, async () => new Map());
    expect(lesson).toEqual(STAFFORD);
    expect(report.unanswered).toBe(ASKED);
  });
});

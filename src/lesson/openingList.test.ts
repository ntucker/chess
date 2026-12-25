import { describe, expect, it } from '@jest/globals';

import { LESSON_INDEX } from '@/resources/lesson';

import { lessonIndex } from './openings';
import { BOTVINNIK, FIXTURE_INDEX, FIXTURE_LESSONS } from './openings.fixture';
import { listedPath, listPlace, openingList, type ListedVariation } from './openingList';

const list = openingList(FIXTURE_INDEX);
const caro = list.black.find(({ id }) => id === 'caro-kann')!;
const named = (variations: readonly ListedVariation[], name: string) =>
  variations.find((variation) => variation.name === name)!;
/** The `lesson/variation` of every row under `variation`, it included. */
const rows = (variation: ListedVariation): string[] => [
  `${variation.lesson}/${variation.id}`,
  ...variation.children.flatMap(rows),
];
const branched = openingList(lessonIndex([...Object.values(FIXTURE_LESSONS), BOTVINNIK]));
const branchedSlav = branched.black.find(({ id }) => id === 'slav')!;

describe('openingList', () => {
  it("lists each side's openings in the index's order", () => {
    expect(list.white.map(({ id }) => id)).toEqual(['london']);
    expect(list.black.map(({ id }) => id)).toEqual(['caro-kann', 'slav', 'anti-london']);
  });

  it('roots each opening at its own variation, with the moves that pick it', () => {
    expect(caro.root).toMatchObject({ id: 'caro-kann', name: 'Caro-Kann Defence', line: '1.e4' });
  });

  it("nests variations under their parents, named without the parent's name, moves past the parent's", () => {
    // Studies often name a sub-line with its group.
    const entry = FIXTURE_INDEX['caro-kann'];
    const variations = entry.variations.map((variation) =>
      variation.name === 'Short Variation'
        ? { ...variation, name: 'Advance Variation: Short Variation' }
        : variation,
    );
    const { black } = openingList({ 'caro-kann': { ...entry, variations } });
    const advance = named(black[0].root.children, 'Advance Variation');
    expect(advance.line).toBe('1...c6 2.d4 d5 3.e5');
    expect(named(advance.children, 'Short Variation').line).toBe('3...Bf5 4.Nf3');
  });

  it('nests a lesson that branches from another under the variation it branches from', () => {
    expect(branched.black.map(({ id }) => id)).toEqual(['caro-kann', 'slav', 'anti-london']);
    const semiSlav = named(branchedSlav.root.children, 'Semi-Slav Defence');
    expect(named(semiSlav.children, 'Botvinnik System')).toMatchObject({
      lesson: 'botvinnik',
      id: 'botvinnik',
      line: '5.Bg5',
    });
    expect(branchedSlav.sources).toEqual([...FIXTURE_LESSONS.slav.sources, ...BOTVINNIK.sources]);
  });

  it('lists every shipped lesson once, in the index order, and each of its variations once', () => {
    const shipped = openingList(LESSON_INDEX);
    for (const side of ['white', 'black'] as const)
      expect(shipped[side].map(({ id }) => id)).toEqual(
        Object.entries(LESSON_INDEX)
          .filter(([, entry]) => entry.side === side && !entry.branchOf)
          .map(([id]) => id),
      );
    expect([...shipped.white, ...shipped.black].flatMap(({ root }) => rows(root)).sort()).toEqual(
      Object.entries(LESSON_INDEX)
        .flatMap(([lesson, { variations }]) => variations.map(({ id }) => `${lesson}/${id}`))
        .sort(),
    );
  });
});

describe('listedPath', () => {
  const advance = named(caro.root.children, 'Advance Variation');
  const short = named(advance.children, 'Short Variation');

  it('lists each row from the opening down to a place, or none for one not in it', () => {
    expect(listedPath(caro.root, { lesson: 'caro-kann', variation: short.id })).toEqual([
      caro.root,
      advance,
      short,
    ]);
    expect(listedPath(caro.root, { lesson: 'caro-kann', variation: 'semi-slav' })).toEqual([]);
    expect(listedPath(caro.root, { lesson: 'slav' })).toEqual([]);
    expect(listedPath(caro.root)).toEqual([]);
  });

  it("goes to where a lesson's tree starts for a place without a variation", () => {
    expect(listedPath(caro.root, { lesson: 'caro-kann' })).toEqual([caro.root]);
    expect(listedPath(branchedSlav.root, { lesson: 'botvinnik' }).map(({ id }) => id)).toEqual([
      'slav',
      'semi-slav',
      'botvinnik',
    ]);
  });
});

describe('listPlace', () => {
  it('keeps the lesson and variation an address names, when the index has them', () => {
    expect(listPlace(FIXTURE_INDEX, 'slav', 'semi-slav')).toEqual({
      lesson: 'slav',
      variation: 'semi-slav',
    });
    expect(listPlace(FIXTURE_INDEX, 'slav', 'nope')).toEqual({ lesson: 'slav' });
    expect(listPlace(FIXTURE_INDEX, 'nope', 'semi-slav')).toBeUndefined();
    expect(listPlace(FIXTURE_INDEX)).toBeUndefined();
  });
});

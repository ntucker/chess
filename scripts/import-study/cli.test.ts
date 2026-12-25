import { describe, expect, it } from '@jest/globals';

import { readCommand, UsageError } from './cli';

const read = (...args: string[]) =>
  readCommand(
    {
      usage: 'Usage: yarn report <lesson> [flags]',
      names: 1,
      known: ['london', 'slav'],
      flags: {
        from: 'moves',
        side: ['white', 'black'],
        maia: [1100, 1900],
        plies: 'whole',
        top: 'limit',
        floor: 'share',
        out: 'path',
        engines: 'count',
        json: 'nothing',
        refresh: 'maybe time',
      },
    },
    args,
  );

describe('readCommand', () => {
  it('reads names and flags in any order, each flag as what it takes', () => {
    expect(
      read(
        '--json',
        '--top',
        '20',
        'london',
        '--side=black',
        '--from',
        '1.d4 d5',
        '--engines=4',
        '--floor=0.02',
        '--out=report.md',
      ),
    ).toEqual({
      names: ['london'],
      flags: {
        json: true,
        top: 20,
        side: 'black',
        from: ['d2d4', 'd7d5'],
        engines: 4,
        floor: 0.02,
        out: 'report.md',
      },
    });
  });

  it('leaves out what was not given', () => {
    expect(read()).toEqual({ names: [], flags: {} });
  });

  it('reads a choice as the list has it', () => {
    expect(read('--maia', '1900').flags.maia).toBe(1900);
  });

  it('reads empty text as no moves, from the start', () => {
    expect(read('--from', '').flags.from).toEqual([]);
  });

  it('takes no limit, such as every row', () => {
    expect(read('--top', 'Infinity').flags.top).toBe(Infinity);
  });

  it('reads 0, not as left out', () => {
    expect(read('--plies', '0').flags.plies).toBe(0);
  });

  it('reads a flag that may take a time with or without it, never the next word', () => {
    expect(read('--refresh', 'london')).toEqual({ names: ['london'], flags: { refresh: true } });
    expect(read('--refresh=2026-12-01').flags.refresh).toEqual(new Date('2026-12-01'));
    const resumed = '2026-12-01T09:30:15.250Z';
    expect(read(`--refresh=${resumed}`).flags.refresh).toEqual(new Date(resumed));
  });

  it.each([
    ['a mistyped flag', ['--jsn'], '--jsn'],
    ['a mistyped flag after a name', ['london', '--tpo', '20'], '--tpo'],
    ['a flag with one dash', ['-json'], '-j'],
    ['a name too many', ['london', 'slav'], 'slav'],
    ['a name it does not know', ['londno'], 'londno'],
    ['a flag missing its value', ['--from'], '--from'],
    ['a flag taking the next flag as its value', ['--from', '--json'], '--from'],
    ['a value for a flag that takes none', ['--json=yes'], '--json'],
    ['a flag given twice', ['--top', '5', '--top', '6'], '--top is given twice'],
    [
      'a flag given twice, once taking the name after it as its value',
      ['--refresh', 'london', '--refresh=2026-12-01'],
      '--refresh is given twice',
    ],
    ['a number that is none', ['--top', '2o'], '--top must be a whole number'],
    ['an empty number', ['--top', ''], '--top must be a whole number'],
    ['a number under 0', ['--top=-1'], '--top must be a whole number'],
    ['part of a row', ['--top', '1.5'], '--top must be a whole number'],
    ['plies without end', ['--plies', 'Infinity'], '--plies must be a whole number'],
    ['a share over 1', ['--floor', '2'], '--floor must be from 0 to 1'],
    ['an empty share', ['--floor', ''], '--floor must be from 0 to 1'],
    ['a time that is none', ['--refresh=today'], '--refresh must be a time'],
    ['an empty time', ['--refresh='], '--refresh must be a time'],
    ['a day cut short', ['--refresh=2026-12-'], '--refresh must be a time'],
    ['a day its month does not have', ['--refresh=2026-02-30'], '--refresh must be a time'],
    ['an illegal move', ['--from', '1.e4 e4'], 'Not a legal move here: e4'],
    ['an empty file name', ['--out='], '--out must name a file'],
    ['a file name from a variable that is not set', ['--out', ''], '--out must name a file'],
    ['no engines', ['--engines', '0'], '--engines must be a whole number'],
    ['part of an engine', ['--engines', '1.5'], '--engines must be a whole number'],
    ['a word off the list', ['--side', 'wite'], '--side must be one of white, black'],
    ['a number off the list', ['--maia', '1450'], '--maia must be one of 1100, 1900'],
  ])('refuses %s, naming it and the usage', (_, args, named) => {
    expect(() => read(...args)).toThrow(named);
    expect(() => read(...args)).toThrow('Usage: yarn report');
    expect(() => read(...args)).toThrow(UsageError);
  });
});

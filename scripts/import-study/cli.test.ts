import { describe, expect, it } from '@jest/globals';

import { readCommand, UsageError } from './cli';

const read = (...args: string[]) =>
  readCommand(
    {
      usage: 'Usage: yarn report <lesson> [flags]',
      names: 1,
      known: ['london', 'slav'],
      flags: {
        from: 'text',
        side: ['white', 'black'],
        maia: [1100, 1900],
        band: 'number',
        engines: 'count',
        json: 'nothing',
        refresh: 'maybe text',
      },
    },
    args,
  );

describe('readCommand', () => {
  it('reads names and flags in any order, each flag as what it takes', () => {
    expect(
      read(
        '--json',
        '--band',
        '1400',
        'london',
        '--side=black',
        '--from',
        '1.d4 d5',
        '--engines=4',
      ),
    ).toEqual({
      names: ['london'],
      flags: { json: true, band: 1400, side: 'black', from: '1.d4 d5', engines: 4 },
    });
  });

  it('leaves out what was not given', () => {
    expect(read()).toEqual({ names: [], flags: {} });
  });

  it('reads a choice as the list has it', () => {
    expect(read('--maia', '1900').flags.maia).toBe(1900);
  });

  it('keeps an empty text, such as no moves from the start', () => {
    expect(read('--from', '').flags.from).toBe('');
  });

  it('takes an unlimited number, such as every row', () => {
    expect(read('--band', 'Infinity').flags.band).toBe(Infinity);
  });

  it('reads a flag that may take text with or without it, never the next word', () => {
    expect(read('--refresh', 'london')).toEqual({ names: ['london'], flags: { refresh: true } });
    expect(read('--refresh=2026-12-01').flags.refresh).toBe('2026-12-01');
  });

  it.each([
    ['a mistyped flag', ['--jsn'], '--jsn'],
    ['a mistyped flag after a name', ['london', '--bnad', '1400'], '--bnad'],
    ['a flag with one dash', ['-json'], '-j'],
    ['a name too many', ['london', 'slav'], 'slav'],
    ['a name it does not know', ['londno'], 'londno'],
    ['a flag missing its value', ['--from'], '--from'],
    ['a flag taking the next flag as its value', ['--from', '--json'], '--from'],
    ['a value for a flag that takes none', ['--json=yes'], '--json'],
    ['a number that is none', ['--band', '14oo'], '--band must be a number'],
    ['an empty number', ['--band', ''], '--band must be a number'],
    ['a number under 0', ['--band=-1'], '--band must be a number'],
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

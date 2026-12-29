import { describe, expect, it } from '@jest/globals';

import { OPPONENTS } from '@/opponent/opponent';

import {
  DEFAULT_SETTINGS,
  parseSettings,
  type Settings,
  settingsNow,
  settingsReducer,
} from './settings';

describe('settings', () => {
  it('ranks the opponents from Maia 1100 through Patricia up to full Stockfish', () => {
    expect(OPPONENTS).toEqual([
      1100,
      1200,
      1300,
      1400,
      1500,
      1600,
      1700,
      1800,
      1900,
      'patricia-2k',
      'patricia-8k',
      'patricia-64k',
      'patricia-full',
      'stockfish',
      'stockfish-full',
    ]);
  });

  it('reads back what it saved', () => {
    const chosen = settingsReducer(DEFAULT_SETTINGS, {
      type: 'chosen',
      choice: { opponent: 'stockfish' },
    });
    expect(chosen).toEqual({ ...DEFAULT_SETTINGS, opponent: 'stockfish' });
    const rated = {
      opponent: 1900,
      profile: { site: 'chess.com', name: 'Erik' },
      people: [
        {
          site: 'lichess',
          name: 'Anna',
          also: [{ site: 'chess.com', name: 'anna_k' }],
          level: 'patricia-2k',
        },
        { site: 'chess.com', name: 'Erik', level: 1100 },
      ],
      mine: [{ site: 'lichess', name: 'Me' }],
      evaluationEngine: 'maia',
      auto: false,
      showMoves: false,
      showTraps: true,
      side: 'white',
      theme: 'dark',
      notation: 'letters',
    } as const;
    expect(parseSettings(JSON.stringify(rated))).toEqual(rated);
  });

  it('reads a value that is missing or no longer a choice as its default', () => {
    expect(parseSettings('{"opponent":1550,"evaluationEngine":"maia","auto":"no"}')).toEqual({
      ...DEFAULT_SETTINGS,
      opponent: 1500,
      evaluationEngine: 'maia',
    });
    expect(parseSettings('{"opponent":"1900","theme":"sepia"}')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
  });

  it('reads the people without the damaged ones, and nobody chosen who is not among them', () => {
    const people = [{ site: 'lichess', name: 'Anna' }, 'Ned', { site: 'playchess', name: 'Eve' }];
    const read = (name: string) =>
      parseSettings(JSON.stringify({ people, profile: { site: 'lichess', name } }));
    expect(read('anna')).toEqual({
      ...DEFAULT_SETTINGS,
      profile: { site: 'lichess', name: 'anna' },
      people: [{ site: 'lichess', name: 'Anna', level: 1500 }],
    });
    expect(read('Eve').profile).toBeUndefined();
  });

  it('gives each person their own strength, beside the one for nobody in particular', () => {
    const anna = { site: 'lichess', name: 'Anna' } as const;
    const own = { ...DEFAULT_SETTINGS, opponent: 1300 } as const;
    const added = settingsReducer(own, {
      type: 'personAdded',
      id: anna,
      level: 1800,
    });
    expect(settingsNow(added)).toMatchObject({ profile: anna, opponent: 1800 });
    const set = settingsReducer(added, { type: 'chosen', choice: { opponent: 1100 } });
    expect(settingsNow(set).opponent).toBe(1100);
    // Found again, they stay as set.
    const again = settingsReducer(set, { type: 'personAdded', id: anna, level: 1800 });
    expect(settingsNow(again).opponent).toBe(1100);
    // With no rating, a person starts at the learner's own strength, not the last person's.
    const ned = { site: 'lichess', name: 'Ned' } as const;
    const unrated = settingsReducer(set, { type: 'personAdded', id: ned, level: undefined });
    expect(settingsNow(unrated).opponent).toBe(1300);
    const nobody = settingsReducer(set, { type: 'chosen', choice: { profile: undefined } });
    expect(settingsNow(nobody).opponent).toBe(1300);
    expect(settingsReducer(set, { type: 'personRemoved', id: anna })).toEqual(own);
  });

  describe("a person's accounts", () => {
    const anna = { site: 'lichess', name: 'Anna' } as const;
    const annaK = { site: 'chess.com', name: 'anna_k' } as const;
    const ned = { site: 'lichess', name: 'Ned' } as const;
    const from = (...people: Settings['people']): Settings => ({
      ...DEFAULT_SETTINGS,
      people,
      profile: ned,
    });
    const both = { ...anna, also: [annaK], level: 1800 } as const;
    const nedToo = { ...ned, level: 1300 } as const;

    it('join as one, who plays from now on, and split into a person each', () => {
      const joined = settingsReducer(from({ ...anna, level: 1800 }, nedToo), {
        type: 'accountJoined',
        id: anna,
        account: annaK,
      });
      expect(joined.people).toEqual([both, nedToo]);
      expect(settingsNow(joined)).toMatchObject({ profile: both, opponent: 1800 });
      const again = settingsReducer(joined, { type: 'accountJoined', id: anna, account: annaK });
      expect(again).toBe(joined);

      const splitAt = (level: Settings['opponent'] | undefined) =>
        settingsReducer(joined, {
          type: 'accountsSplit',
          id: anna,
          levels: { 'chess.com/anna_k': level },
        });
      const annaToo = { ...anna, level: 1800 };
      expect(splitAt(1100).people).toEqual([annaToo, { ...annaK, level: 1100 }, nedToo]);
      expect(splitAt(undefined).people).toEqual([annaToo, { ...annaK, level: 1800 }, nedToo]);
      expect(splitAt(1100).profile).toEqual(anna);
    });

    it("are one person's each: joined to another, one leaves whoever had it, with what else is theirs", () => {
      const toAnna = (...people: Settings['people']) =>
        settingsReducer(from(...people, { ...anna, level: 1800 }), {
          type: 'accountJoined',
          id: anna,
          account: annaK,
        }).people;
      expect(toAnna({ ...annaK, level: 1100 }, nedToo)).toEqual([nedToo, both]);
      expect(toAnna({ ...ned, also: [annaK], level: 1300 })).toEqual([nedToo, both]);
      expect(toAnna({ ...annaK, also: [ned], level: 1300 })).toEqual([nedToo, both]);
    });

    it('count at the pace chosen for the person, also once one joins or is split off', () => {
      const atRapid = settingsReducer(from(both, nedToo), {
        type: 'speedChosen',
        id: anna,
        speed: 'rapid',
      });
      expect(atRapid.people).toEqual([{ ...both, speed: 'rapid' }, nedToo]);
      expect(settingsNow({ ...atRapid, profile: anna }).profile).toEqual({
        ...both,
        speed: 'rapid',
      });
      expect(parseSettings(JSON.stringify(atRapid)).people).toEqual(atRapid.people);
      const bullet = JSON.stringify({ people: [{ ...anna, speed: 'bullet' }] });
      expect(parseSettings(bullet).people[0].speed).toBe(undefined);

      const split = settingsReducer(atRapid, { type: 'accountsSplit', id: anna, levels: {} });
      expect(split.people.map(({ name, speed }) => [name, speed])).toEqual([
        [anna.name, 'rapid'],
        [annaK.name, undefined],
        [ned.name, undefined],
      ]);
      const taken = settingsReducer(atRapid, { type: 'accountJoined', id: ned, account: annaK });
      expect(taken.people[0]).toEqual({ ...anna, level: 1800, speed: 'rapid' });
      const all = settingsReducer(atRapid, { type: 'speedChosen', id: anna, speed: undefined });
      expect(all.people).toEqual([both, nedToo]);
    });

    it('each find the person, and all go with them', () => {
      const found = settingsReducer(from(both, nedToo), {
        type: 'personAdded',
        id: { ...annaK, name: 'ANNA_K' },
        level: 1100,
      });
      expect(found.people).toEqual([both, nedToo]);
      expect(found.profile).toEqual(anna);
      expect(settingsReducer(found, { type: 'personRemoved', id: anna }).people).toEqual([nedToo]);
    });

    it('read without the damaged ones', () => {
      const also = [annaK, { site: 'playchess', name: 'anna' }, 'anna'];
      const read = (saved: unknown) =>
        parseSettings(JSON.stringify({ people: [{ ...anna, level: 1800, also: saved }] })).people;
      expect(read(also)).toEqual([both]);
      expect(read([])).toEqual([{ ...anna, level: 1800 }]);
      expect(read('anna_k')).toEqual([{ ...anna, level: 1800 }]);
    });
  });

  it('reads a Patricia step saved under its old name as the same step, and an unknown one as the default', () => {
    expect(parseSettings('{"opponent":"patricia-expert"}').opponent).toBe('patricia-8k');
    expect(parseSettings('{"opponent":"patricia-master"}').opponent).toBe('patricia-64k');
    expect(parseSettings('{"opponent":"toString"}').opponent).toBe(DEFAULT_SETTINGS.opponent);
  });
});

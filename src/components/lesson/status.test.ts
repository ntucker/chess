import type { Speed } from '@/import/game';
import { describe, expect, it } from '@jest/globals';

import type { LeftGuides } from '@/lesson/guides';
import type { LessonView } from '@/lesson/view';

import { type CueStatus, describeStatus, headlineNews, shownEnding } from './status';

const INPUT = {
  picking: false,
  loading: false,
  title: 'Italian Game',
  names: ['Giuoco Piano'],
  rival: 'Black',
  engine: 'Maia',
  replying: false,
  viewing: false,
  auto: true,
  canPlay: true,
  lineEnded: false,
  lineCompleted: false,
  startsRun: false,
};

const view = (place: LessonView['place']) => ({ place, learnerToMove: true, ply: 8 });

describe('describeStatus', () => {
  it('says the guide has no moves off it and at a line end', () => {
    expect(describeStatus(view('beyond'), INPUT)).toMatchObject({
      title: 'Off the guide.',
      pastGuide: 'Off the guide',
    });
    expect(describeStatus(view('end'), { ...INPUT, lineEnded: true })).toMatchObject({
      title: 'End of this line.',
      pastGuide: 'End of this line',
    });
  });

  it("names the other side's guides that go on where the learner's stops", () => {
    const detail = (place: LessonView['place'], facing: string[], auto = true) =>
      describeStatus(view(place), { ...INPUT, lineEnded: place === 'end', facing, auto }).detail;
    expect(detail('beyond', ['Anti-Italian'])).toBe(
      "Black's guide goes on from here: Anti-Italian. Step back to return to yours, or play on against Maia.",
    );
    expect(detail('end', ['One', 'Two'], false)).toBe(
      "Black's guides go on from here: One and Two. Step back to return to yours, or play on, moving both sides.",
    );
    expect(detail('beyond', [])).toMatch(/^This position isn't in the lesson\./);
  });

  it("tells a clean run that its line is done where the guide's own move ended it", () => {
    const ended = (lineCompleted: boolean, clean: boolean) =>
      describeStatus(view('end'), {
        ...INPUT,
        lineEnded: true,
        lineCompleted,
        practice: { clean },
      });
    expect(ended(true, true)).toMatchObject({ title: 'Line complete.' });
    // Another way there passes nothing, and is no slip either.
    expect(ended(false, true)).toMatchObject({
      title: 'End of this line.',
      detail: expect.stringMatching(/^The guide stops here/),
    });
    expect(ended(true, false).detail).toMatch(/^This run wasn’t clean/);
  });

  it('tells a clean run that its line is done where the game goes on in another lesson', () => {
    const at = { ...INPUT, wentOnFrom: 'Boden-Kieseritzky Gambit' };
    const headline = (clean: boolean) =>
      describeStatus(view('inside'), { ...at, practice: { clean } });
    expect(headline(true)).toMatchObject({
      title: 'Line complete.',
      detail: 'A clean run of Boden-Kieseritzky Gambit. The game goes on in Italian Game.',
    });
    expect(headline(false)).toMatchObject({ title: 'Your move.' });
  });

  it('tells Practice what the guides play where the learner left them for another opening', () => {
    const vienna = { titles: ['Vienna Gambit'], moves: ['3.f4'] };
    const headline = (recommended: LeftGuides['recommended'], learnerToMove: boolean) =>
      describeStatus(
        { ...view('inside'), learnerToMove },
        {
          ...INPUT,
          left: { recommended, goesOnIn: "Bishop's System" },
          practice: { clean: false },
        },
      );
    const detail = "The Vienna Gambit plays 3.f4. This goes on in Bishop's System.";
    expect(headline([vienna], false)).toMatchObject({ title: 'Checking your move…', detail });
    // Still at the learner's turn after the reply, all of it news, which a wide screen shows.
    expect(headline([vienna], true)).toEqual({
      eyebrow: 'Giuoco Piano',
      title: 'You left the line.',
      detail,
    });
    const italian = { titles: ['Italian Game'], moves: ['3.Bc4', '3.d4'] };
    expect(headline([vienna, italian], false).detail).toMatch(
      /^The Vienna Gambit plays 3\.f4 and the Italian Game plays 3\.Bc4 or 3\.d4\. /,
    );
    const both = { titles: ["Bishop's System", 'Vienna Gambit'], moves: ['4.d3'] };
    expect(headline([both], false).detail).toMatch(
      /^The Bishop's System and the Vienna Gambit play 4\.d3\. /,
    );
    // Held while the learner has still to find it.
    expect(headline([{ ...vienna, moves: [] }], false).detail).toMatch(
      /^The Vienna Gambit plays another move\. /,
    );
  });

  it("names a cue until the line's reply is played, then the payoff", () => {
    const cue = { mistake: 'Nxe5', reply: 'c6', share: 0.31 } as const;
    const headline = (replied: boolean, payoff: CueStatus['payoff']) =>
      describeStatus(view('inside'), { ...INPUT, cue: { ...cue, replied, payoff } });
    expect(headline(false, 'ahead')).toEqual({
      eyebrow: 'Giuoco Piano',
      title: 'Your cue.',
      titleTip: "About 31% of players at your opponent's rating make this mistake here.",
      detail: 'Nxe5 is a mistake. Find the move that punishes it.',
    });
    expect(headline(true, 'playing')).toMatchObject({ title: 'The payoff.' });
    expect(headline(true, 'done')).toMatchObject({ title: 'Payoff complete.' });
    expect(headline(true, 'none')).toMatchObject({
      title: 'Found it.',
      detail: 'c6 punishes Nxe5.',
    });
  });

  it('says how often the person played against made the mistake, and that once may not be a habit', () => {
    const tip = (games: number, of: number, speed?: Speed) => {
      const person = { name: 'Ned', speed, games, of };
      const cue = { mistake: 'Nxe5', reply: 'c6', share: 0.31, person } as const;
      return describeStatus(view('inside'), {
        ...INPUT,
        cue: { ...cue, replied: false, payoff: 'ahead' },
      }).titleTip;
    };
    expect(tip(8, 9)).toBe('Ned made this mistake in 8 of their 9 games from here.');
    expect(tip(1, 9)).toBe(
      'Ned made this mistake in 1 of their 9 games from here, so next time they may play something else.',
    );
    expect(tip(1, 1)).toBe(
      'Ned made this mistake in their one game from here, so next time they may play something else.',
    );
    expect(tip(0, 9)).toBe('Ned never made this mistake in their 9 games from here.');
    // They may have in the games that don't count.
    expect(tip(0, 9, 'rapid')).toBe(
      'Ned never made this mistake in their 9 rapid games from here.',
    );
  });

  it('leaves it out inside the guide', () => {
    expect(describeStatus(view('inside'), INPUT).pastGuide).toBeUndefined();
  });

  it('tells how the game ended, over where the guide stands', () => {
    const ended = (ending: NonNullable<Parameters<typeof describeStatus>[1]['ending']>) =>
      describeStatus(view('beyond'), { ...INPUT, ending });
    expect(ended({ mood: 'won', reason: 'checkmate' })).toEqual({
      eyebrow: 'Giuoco Piano',
      title: 'Checkmate. Bravo!',
      detail: 'You won. Take a bow, then see how it went.',
    });
    expect(ended({ mood: 'lost', reason: 'checkmate' })).toMatchObject({
      title: 'Checkmate.',
      detail: 'Black won this one. The review shows where it turned.',
    });
    expect(ended({ mood: 'drawn', reason: 'stalemate' })).toMatchObject({
      title: 'A draw.',
      detail: 'By stalemate.',
    });
  });
});

describe('headlineNews', () => {
  const offGuide = describeStatus(view('beyond'), INPUT);
  const lineEnd = describeStatus(view('end'), { ...INPUT, lineEnded: true });
  const closed = { aside: false, scoresheetShown: false, failed: false };

  it('draws nothing where the aside tells the headline', () => {
    expect(headlineNews(offGuide, { ...closed, aside: true })).toBe('none');
    expect(headlineNews(offGuide, closed)).toBe('all');
  });

  it('leaves "Off the guide" untold over the shown scoresheet, unless the opponent failed', () => {
    const open = { ...closed, aside: true, scoresheetShown: true };
    expect(headlineNews(offGuide, open)).toBe('none');
    expect(headlineNews(offGuide, { ...open, failed: true })).toBe('all');
    // Where no aside would tell it (Stockfish's moves aren't listed), the scoresheet's rule holds all the same.
    expect(headlineNews(offGuide, { ...open, aside: false })).toBe('none');
    expect(headlineNews(offGuide, { ...open, aside: false, failed: true })).toBe('all');
    expect(headlineNews(lineEnd, open)).toBe('all');
    expect(headlineNews(describeStatus(view('inside'), { ...INPUT, viewing: true }), open)).toBe(
      'detail',
    );
  });
});

describe('shownEnding', () => {
  const mate = { reason: 'checkmate', winner: 'white' } as const;
  const shown = { result: mate, atLatest: true, playing: false };
  it('tells how the game ended, for the side the learner played', () => {
    expect(shownEnding(shown, 'white')).toEqual({ mood: 'won', reason: 'checkmate' });
    expect(shownEnding(shown, 'black')).toEqual({ mood: 'lost', reason: 'checkmate' });
  });
  it('waits while the board shows another position', () => {
    expect(shownEnding({ ...shown, atLatest: false }, 'white')).toBeUndefined();
    expect(shownEnding({ ...shown, playing: true }, 'white')).toBeUndefined();
    expect(shownEnding({ ...shown, result: undefined }, 'white')).toBeUndefined();
  });
});

import { listed } from '@/words';
import { type MoveQuality, percent } from '@/analysis/quality';
import type { HeadlineProps, News } from '@/components/StatusHeadline';
import { endingHeadline, resultVerdict, type Verdict } from '@/game/ending';
import type { Color, GameResult } from '@/game/replay';
import type { Acts } from '@/lesson/cue';
import type { LeftGuides } from '@/lesson/guides';
import { type GameCount, gameCountText, theirGamesText } from '@/lesson/share';
import type { LessonView } from '@/lesson/view';
import { gameNoun, type NamedPerson } from '@/profile/person';
import { qualityLooks } from '@/theme/moveQuality';

/** The name of the screen where the openings are picked. */
export const OPENINGS_TITLE = 'Openings';

/** The titles of the headlines telling that the guide has no moves here, also the heading of what they tell (`pastGuide`). */
const OFF_GUIDE = 'Off the guide';
const LINE_END = 'End of this line';

/** The headline while a lesson loads. */
export const LOADING = { title: 'Setting the stage…', detail: 'Loading the lesson.' } as const;

interface StatusInput {
  /** Whether the board shows where the openings are picked (`PathStep.picking`). */
  readonly picking: boolean;
  /** The next page has been loading long enough to say so, with no row of the list showing it. */
  readonly loading: boolean;
  /** The lesson's title, for a position before any variation. */
  readonly title: string;
  /** The names along the board's variation (`pathNames`). */
  readonly names: readonly string[];
  /** The opponent's side, as shown: "White". */
  readonly rival: string;
  /** Who plays past the guide: "Maia", or the person chosen. */
  readonly engine: string;
  /** The opponent is replying to the position shown (`Game.replying`). */
  readonly replying: boolean;
  /** The board shows an earlier move than the latest. */
  readonly viewing: boolean;
  /** Auto play: the opponent plays on by itself past the guide. */
  readonly auto: boolean;
  /** The learner may play the side to move's move now: on the opponent's turn, they pick it. */
  readonly canPlay: boolean;
  /** The headline tells of a guide line's end (`Guidance.lineEnded`). */
  readonly lineEnded: boolean;
  /** That line was played to its end by the guide's own move (`endedAt`), so a clean run passes it. */
  readonly lineCompleted: boolean;
  /** The title of another lesson whose line the game has just played to its end, going on in this one (`endedAt`). */
  readonly wentOnFrom?: string;
  /** What the guides recommend where the learner has just left them for another opening. */
  readonly left?: LeftGuides;
  /**
   * No move of the learner's comes before the board's position: the learner
   * has yet to move, and a move there starts a Practice run, so it's no
   * take-back (`beforeSideMoves`).
   */
  readonly startsRun: boolean;
  /** In Practice: whether the run is clean, and the label of the move the board shows. */
  readonly practice?: { readonly clean: boolean; readonly verdict?: MoveQuality };
  /** How the game ended for the learner, while the board shows its final position. */
  readonly ending?: Verdict;
  /** The cue the board is in, in Explore (`cueHeadline`). */
  readonly cue?: CueStatus;
  /** The titles of the other side's guides that go on from here (`Facing.moves`). */
  readonly facing?: readonly string[];
}

/** A cue's acts with the moves its headline names, as the scoresheet writes them. */
export interface CueStatus extends Pick<Acts, 'replied' | 'payoff'> {
  /** The other side's mistake: "Bg5". */
  readonly mistake: string;
  /** The line's reply, which punishes it: "Nxe4". */
  readonly reply: string;
  /** How often players in the opponent's band play the mistake there (0 to 1), where counted. */
  readonly share?: number;
  /** The person played against, where they have games from there: in how many they made the mistake. */
  readonly person?: GameCount & NamedPerson;
}

/** The panel's headline, as `describeStatus` gives it. */
export type Status = Pick<HeadlineProps, 'eyebrow' | 'title' | 'titleTip' | 'detail' | 'news'> & {
  /**
   * Where the headline tells that the guide has no moves here (off it, or at
   * a line's end), its title as a heading for the detail told apart from it.
   */
  readonly pastGuide?: string;
};

/**
 * The panel's headline: where the lesson stands and whose move it is, or
 * how the game ended. In Practice, right after the learner's move, it judges
 * that move first.
 * `news` says what of it is news, where the title only says whose move it
 * is (`detail`), or the detail is also how to use the screen, once the
 * learner has moved and so has seen how (`none`); left out, all of it is
 * news. See `StatusHeadline`.
 */
export function describeStatus(
  view: Pick<LessonView, 'place' | 'learnerToMove' | 'ply'>,
  {
    picking,
    loading,
    title,
    names,
    rival,
    engine,
    replying,
    viewing,
    auto,
    canPlay,
    lineEnded,
    lineCompleted,
    wentOnFrom,
    left,
    startsRun,
    practice,
    ending,
    cue,
    facing = [],
  }: StatusInput,
): Status {
  if (loading) return { eyebrow: picking ? OPENINGS_TITLE : title, ...LOADING };
  if (picking)
    return {
      eyebrow: OPENINGS_TITLE,
      title: 'Pick an opening.',
      detail:
        'Each move here leads to the lesson named beside it. Play one on the board or in the list.',
    };
  const eyebrow = names.join(' · ') || title;
  if (ending) return { eyebrow, ...endingHeadline(ending, rival) };
  if (cue) return { eyebrow, ...cueHeadline(cue) };
  // Beyond the guide with auto play off, nobody replies: the learner moves both sides.
  const playOn = auto ? `play on against ${engine}` : 'play on, moving both sides';
  const goesOn =
    facing.length > 0 &&
    `${rival}'s ${facing.length > 1 ? 'guides go' : 'guide goes'} on from here: ${listed(facing)}. Step back to return to yours, or ${playOn}.`;
  if (lineEnded && lineCompleted && practice?.clean)
    return {
      eyebrow,
      title: 'Line complete.',
      detail:
        'A clean run: each of your moves from the book or an opportunity, and nothing taken back.',
    };
  if (wentOnFrom && practice?.clean)
    return {
      eyebrow,
      title: 'Line complete.',
      detail: `A clean run of ${wentOnFrom}. The game goes on in ${title}.`,
    };
  if (lineEnded)
    return {
      eyebrow,
      title: `${LINE_END}.`,
      detail:
        practice && !practice.clean
          ? 'This run wasn’t clean: a slip, a take-back, or Practice chosen after your first move. Go back to your first move and play it through.'
          : goesOn || `The guide stops here. Step back to try another branch, or ${playOn}.`,
      pastGuide: LINE_END,
    };
  // An `end` place is always a line end the headline tells (see above).
  if (view.place === 'beyond')
    return {
      eyebrow,
      title: `${OFF_GUIDE}.`,
      detail:
        goesOn ||
        `This position isn't in the lesson. Step back to return to the guide, or ${playOn}.`,
      pastGuide: OFF_GUIDE,
    };
  const leftDetail = practice && left && leftText(left);
  // Still news past the opponent's reply, which comes too soon to have read it before.
  if (view.learnerToMove && leftDetail)
    return { eyebrow, title: 'You left the line.', detail: leftDetail };
  if (view.learnerToMove)
    return {
      eyebrow,
      title: 'Your move.',
      // Only Explore's detail at the latest move is how-to; the others say what a move here does.
      news: !startsRun && !practice && !viewing ? 'none' : 'detail',
      detail:
        practice && startsRun && viewing
          ? YOUR_MOVE.practice.restart
          : YOUR_MOVE[practice ? 'practice' : 'explore'][viewing ? 'viewing' : 'latest'],
    };
  const reply = canPlay
    ? `Choose ${rival}'s reply.`
    : replying
      ? `${rival} is choosing…`
      : `${rival}'s move.`;
  if (practice && view.ply > 0)
    return {
      eyebrow,
      title: practice.verdict ? `${qualityLooks[practice.verdict].name}.` : 'Checking your move…',
      detail: leftDetail ?? reply,
    };
  return {
    eyebrow,
    title: reply,
    news: startsRun ? 'detail' : 'none',
    detail: canPlay
      ? 'Point at a reply to see what it aims for, then play it.'
      : 'Point at a reply to see what it aims for.',
  };
}

/**
 * What Practice says of a move that left the guides for another opening.
 * Example: "The Vienna Gambit plays 3.f4. This goes on in Bishop's System."
 */
function leftText({ recommended, goesOnIn }: LeftGuides): string {
  const plays = recommended.map(({ titles, moves }, n) => {
    const guides = listed(titles.map((title, i) => `${n + i ? 'the' : 'The'} ${title}`));
    return `${guides} ${titles.length > 1 ? 'play' : 'plays'} ${listed(moves, 'or') || 'another move'}`;
  });
  return `${listed(plays)}. This goes on in ${goesOnIn}.`;
}

/**
 * How the game ended, for the headline: only while the board shows its final
 * position, not a move stepped back to or an idea played over it.
 */
export const shownEnding = (
  { result, atLatest, playing }: { result?: GameResult; atLatest: boolean; playing: boolean },
  learner: Color,
): Verdict | undefined =>
  result && atLatest && !playing ? resultVerdict(result, learner) : undefined;

/** What a narrow page's layout around the headline shows, for `headlineNews`. */
interface Surroundings {
  /** The idea pane's place tells the past-guide headline (the model's `aside`, drawn by PhoneLesson). */
  readonly aside: boolean;
  /** The scoresheet's page shows in place of the panes, and the aside with them. */
  readonly scoresheetShown: boolean;
  /** The opponent didn't answer, so the headline draws its retry. */
  readonly failed: boolean;
}

/**
 * What a narrow page draws of the headline (`news`): nothing where the aside
 * tells it, nor where the scoresheet's page shows in place of the panes and the
 * headline only says the board is off the guide. A failure keeps it, beside
 * the retry.
 */
export function headlineNews(
  { news, pastGuide }: Pick<Status, 'news' | 'pastGuide'>,
  { aside, scoresheetShown, failed }: Surroundings,
): News {
  const untold = scoresheetShown ? pastGuide === OFF_GUIDE && !failed : aside;
  return untold ? 'none' : (news ?? 'all');
}

/**
 * The detail under "Your move.", by mode and whether an earlier move is
 * shown; `restart` is Practice's when a move there starts a run.
 */
const YOUR_MOVE = {
  explore: {
    latest: 'Point at a candidate or a note to see it on the board, then play any move you like.',
    viewing: 'Play a move here to try another branch.',
  },
  practice: {
    latest: 'No hints in Practice. Play the move you would choose.',
    viewing: 'Playing here takes a move back, which ends a clean run.',
    restart: 'Playing here starts a new run from your first move.',
  },
} as const;

/** How often the person played against made a cue's mistake, and that once may not be a habit. */
function personCue({ name, speed, games, of }: NonNullable<CueStatus['person']>) {
  const noun = gameNoun({ speed });
  if (!games) return `${name} never made this mistake in ${theirGamesText(of, noun)} from here.`;
  const made = `${name} made this mistake in ${gameCountText({ games, of }, noun)} from here`;
  return games > 1 ? `${made}.` : `${made}, so next time they may play something else.`;
}

/**
 * The headline of a cue's acts in Explore (src/lesson/cue.ts): the cue
 * until the line's reply is played, then the payoff. Example: "Your cue."
 * over "Bg5 is a mistake. Find the move that punishes it."
 */
function cueHeadline({
  replied,
  payoff,
  mistake,
  reply,
  share,
  person,
}: CueStatus): Pick<Status, 'title' | 'titleTip' | 'detail'> {
  if (!replied)
    return {
      title: 'Your cue.',
      titleTip: person
        ? personCue(person)
        : share === undefined
          ? undefined
          : `About ${percent(share)} of players at your opponent's rating make this mistake here.`,
      detail: `${mistake} is a mistake. Find the move that punishes it.`,
    };
  switch (payoff) {
    case 'done':
      return { title: 'Payoff complete.', detail: `That is what ${mistake} gave away.` };
    case 'playing':
      return { title: 'The payoff.', detail: `Play on and cash in on ${mistake}.` };
    case 'ahead':
    case 'none':
      return { title: 'Found it.', detail: `${reply} punishes ${mistake}.` };
  }
}

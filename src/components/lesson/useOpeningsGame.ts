import { useRouter } from 'expo-router';
import { type Dispatch, use, useDeferredValue, useEffect, useReducer, useState } from 'react';

import { AT_ONCE } from '@/components/navigation';
import { type GameAction, gameReducer, type GameState, startGame } from '@/game/game';
import type { GameStore } from '@/game/useGame';
import type { PositionKey } from '@/lesson/lesson';
import {
  guideIndexAt,
  guidesOf,
  type GuideStretch,
  lessonHref,
  type LessonIndex,
  lessonOf,
  sameLine,
  startsWith,
  variationLine,
} from '@/lesson/openings';
import {
  addressMoves,
  addressPlayed,
  addressPly,
  addressSide,
  clearedParams,
  type OpeningsParams,
  opportunityHref,
  type PlayedGame,
  readOpportunity,
  START_PARAMS,
} from '@/review/address';
import { LessonIndexContext, type LessonId } from '@/resources/lesson';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import type { Color } from '@/game/replay';

/** An address (`OpeningsParams`) with its lesson checked: `/` or a lesson. */
export type Address = Omit<OpeningsParams, 'id'> & { readonly address?: LessonId };

const sameAddress = (a: Address, b: Address) =>
  a.address === b.address && START_PARAMS.every((param) => a[param] === b[param]);

/**
 * Where an address starts: the moves it names ("Play on from here", or a
 * shared position) shown at its ply; else in a lesson, the line that opens
 * the variation it names, else the first line that picks the lesson; else at
 * the start, no moves.
 */
export function startOf(index: LessonIndex<LessonId>, at: Address): GameState {
  const moves =
    opensAt(index, at) ?? (at.address === undefined ? [] : index[at.address].lines[0].moves);
  return startGame(moves, addressPly(at.ply));
}

/** The line an address opens at: the moves it names, else its lesson's variation's line, if any. */
function opensAt(index: LessonIndex<LessonId>, { address, variation, moves }: Address) {
  const named = addressMoves(moves);
  if (named.length) return named;
  return address === undefined ? undefined : variationLine(index[address], variation);
}

/** The side an address plays from: its lesson's, or at `/` the one it names alongside moves. */
const sideOf = (index: LessonIndex<LessonId>, at: Address) =>
  at.address === undefined ? addressSide(at) : index[at.address].side;

interface Guiding {
  /** The guides the game goes through (`guidesOf`). */
  readonly guides: readonly GuideStretch<LessonId>[];
  /** The place among them of the one the page shows; -1 before the first. */
  readonly at: number;
  /**
   * The lesson the address names: the last of them, whichever the move shown
   * is in, so stepping through the game leaves the address as it is.
   */
  readonly picked?: LessonId;
}

/**
 * The guides of `game`, played as `side`, at the address `at`: the page shows
 * the one the game is in at the move shown (`guidesOf`), so stepping back past
 * a change of guide shows the earlier one. A lesson's own opportunity, opened,
 * keeps the lesson its address names for as long as the game goes through it,
 * since in another its guide would close; one of the learner's set-ups stays
 * open in each lesson its line leads to (`useOpenedSetup`).
 */
function guidingOf(
  index: LessonIndex<LessonId>,
  side: Color,
  { moves, ply }: GameState,
  at: Address,
): Guiding {
  const guides = guidesOf(index, side, moves);
  const keeps = at.opportunity !== undefined && !readOpportunity(at.opportunity).from;
  const kept = keeps ? guides.findLastIndex(({ id }) => id === at.address) : -1;
  return kept >= 0
    ? { guides, at: kept, picked: at.address }
    : { guides, at: guideIndexAt(guides, ply), picked: guides.at(-1)?.id };
}

/** The lesson the page shows of `guiding`, none at the start. */
const lessonIn = ({ guides, at }: Guiding): LessonId | undefined => guides[at]?.id;

/** Whether two games go through the same lessons, so what shows one has loaded all the other needs. */
const sameLessons = (a: Guiding, b: Guiding) =>
  a.guides.length === b.guides.length && a.guides.every(({ id }, n) => id === b.guides[n].id);

/**
 * An address the page sent to follow the game: the lesson it picked, added
 * to the history from `/`; in place of another address, or of an
 * opportunity's at `/`, that lesson or `/`;
 * or a set, which keeps the entry and clears every param it doesn't
 * name: naming none drops the variation or moves, and an opportunity's names
 * the game it shows.
 */
type Send =
  | { readonly how: 'push'; readonly address: LessonId; readonly variation?: undefined }
  | (Address & { readonly how: 'replace' | 'set' });

/** The address the page last caught up with, and its sends on their way, in order. */
interface Synced {
  readonly entry?: string;
  readonly at: Address;
  readonly sent: readonly Send[];
}

/** Where a history entry was, and the game the page had there when it left, from its side. */
interface Visit {
  readonly at: Address;
  readonly game: GameState;
  readonly side: Color;
  readonly played?: PlayedGame;
}

/**
 * The openings page's game store, kept in step with its address: `/`, the start,
 * or `/lesson/<id>`, the lesson `address` names. The game starts where the
 * address says. Picking a lesson moves to its address: from `/` it adds one
 * to the history, so the browser's Back returns to the start (unless the
 * moves `/` names pick it, as a reviewed game's do: Back there would only
 * pick it again, so the lesson replaces it; and so it does an opportunity's
 * entry, whose Back returns to the game it was opened from); from another
 * lesson it replaces that one, and so does `/` when a first move (or the
 * other side's start) picks no lesson, so no other entry's game is lost
 * (`dismissTo` would land on the entry underneath and take its game).
 * An address can also name one of its lesson's variations
 * (`/lesson/<id>?variation=<id>`, from the opening list), which starts the
 * game at the line that opens it, or moves (`?moves=e2e4 c7c6`, the
 * review's "Play on from here"), which start the game having played them; a
 * move past that line drops it. A shared position (`positionHref`) also
 * names the move shown (`?ply=`), and at `/` the side (`?side=`). A game
 * played elsewhere also names where it came from (`GameOrigin`), or that it
 * is `held`, which stays with the game (`played`) into the lesson it picks,
 * while its moves are that game's. An opportunity opened from the list
 * (`opportunityHref`) names its key, which stays with the entry while the
 * game moves on from the same side, and the game it shows: its moves, the
 * move shown and where it was played, which follow the game there, so a
 * reload or Forward shows it.
 *
 * The page keeps each address it sends until it arrives, in order, maybe
 * after the game has moved on; its own keeps the game where it is. Any other
 * address is Back, Forward or a link. In another history entry (`entry`, its
 * route's key: the router makes a new one for a push or a replace) it
 * resumes the game the page had there, if the learner left it from where it
 * still is, else starts the entry's address. In the same entry (only a
 * change of variation or moves keeps it, as a link to the page already open
 * does, such as an Android deep link) it starts the address.
 *
 * The side is the lesson address's, or at a start resumed by Back or Forward
 * the side its game was played from; the `side` setting saves it, so the
 * start, and a reload, show the side last played. At a fresh start it is the
 * setting. Choosing the other side saves it and starts again from the start.
 *
 * The store holds the game as the page shows it: when the game moves to
 * another lesson, the page keeps the older game until that lesson has loaded
 * (`useDeferredValue`); the start loads nothing, so it shows at once. So
 * picking an opening, or going Back or Forward to one, keeps the page on
 * screen rather than a placeholder, while the address moves at once. The
 * store's dispatch acts on the newer game, so while the lesson is `pending`
 * it drops the learner's moves and steps.
 */
export function useOpeningsGame(at: Address, entry: string | undefined) {
  const { address } = at;
  const router = useRouter();
  const index = use(LessonIndexContext);
  const settings = useSettings();
  const settingsDispatch = useSettingsDispatch();
  // The side this page plays: the last lesson address's, or a resumed game's,
  // at once, which the setting saves only after this render; otherwise the setting's.
  const [pageSide, setPageSide] = useState(sideOf(index, at));
  const side = pageSide ?? settings.side;
  const [game, dispatch] = useReducer(gameReducer, undefined, () => startOf(index, at));
  // The game played elsewhere that an address started, kept into the lesson it picks.
  const [played, setPlayed] = useState(() => addressPlayed(at));
  const restart = ({ moves: started, ply }: GameState) =>
    dispatch({ type: 'newGame', moves: started, ply });
  const guiding = guidingOf(index, side, game, at);
  const { picked } = guiding;
  // Checked during render, so the page never shows the old game at the new address.
  const [synced, setSynced] = useState<Synced>({ entry, at, sent: [] });
  // Each history entry the page left, while the game was still at its address.
  const [left, setLeft] = useState<Partial<Record<string, Visit>>>({});
  if (entry !== synced.entry || !sameAddress(at, synced.at)) {
    // One of the page's own sends arriving, maybe after the game has moved on.
    const arrivedAt = synced.sent.findIndex((sent) => sameAddress(sent, at));
    // A lesson's address, or a shared position's at `/`, sets the side,
    // but not back from one the learner chose while the page's own send was on its way.
    const named = sideOf(index, at);
    if (
      named !== undefined &&
      (arrivedAt < 0 || named === side) &&
      (address !== synced.at.address || at.side !== synced.at.side)
    ) {
      setPageSide(named);
    }
    let sent: readonly Send[] = [];
    if (arrivedAt >= 0) {
      sent = synced.sent.slice(arrivedAt + 1);
    } else if (synced.entry === undefined && sameAddress(synced.at, at)) {
      // The entry's key arrived.
      sent = synced.sent;
    } else if (entry !== synced.entry && synced.entry !== undefined) {
      // Back, Forward, or a link: resume the game the entry had, else start it.
      // The game is at `id`'s address: it plays that lesson from its side
      // (lessons of both sides share moves), or at `/`, none from the page's.
      const isAt = (id?: LessonId) =>
        guidingOf(index, id === undefined ? side : index[id].side, game, synced.at).picked === id;
      if (isAt(synced.at.address)) {
        setLeft({ ...left, [synced.entry]: { at: synced.at, game, side, played } });
      }
      const visit = entry === undefined ? undefined : left[entry];
      // A later push can reuse a key that Back left (keys follow the stack).
      const resumed = visit && sameAddress(visit.at, at) ? visit : undefined;
      restart(resumed?.game ?? startOf(index, at));
      setPlayed(resumed ? resumed.played : addressPlayed(at));
      // The side the game was played from: at `/`, maybe not the setting's.
      if (resumed) setPageSide(resumed.side);
    } else {
      // A link to the page already open, such as an Android deep link.
      restart(startOf(index, at));
      setPlayed(addressPlayed(at));
    }
    setSynced({ entry, at, sent });
  } else if (at.opportunity !== synced.at.opportunity) {
    // The entry's opportunity changed in place (closed with nothing under it): the game stays.
    setSynced({ ...synced, at });
  } else {
    const next = nextSend(index, synced, side, picked, game, played);
    if (next) setSynced({ ...synced, sent: [...synced.sent, next] });
  }
  // Saves the side whenever an address or a resumed game sets it, not on
  // each address: a lesson of the same side leaves the setting as it is.
  useEffect(() => {
    if (pageSide !== undefined) settingsDispatch({ type: 'chosen', choice: { side: pageSide } });
  }, [pageSide, settingsDispatch]);
  // The address is outside React, so the page's sends go out in an effect.
  const sending = synced.sent.at(-1);
  useEffect(() => {
    if (sending?.how === 'push') router.push(lessonHref(sending.address), AT_ONCE);
    else if (sending) {
      const { how, address, ...params } = sending;
      const { opportunity, ...shown } = params;
      const pathname = address === undefined ? '/' : lessonHref(address);
      // A set leaves the opportunity as the entry has it: it may have been named anew since.
      if (how === 'set') {
        const cleared = opportunity === undefined ? CLEARED_PARAMS : CLEARED_START;
        router.setParams({ ...cleared, ...shown });
      } else
        router.replace(
          Object.values(params).some((param) => param !== undefined)
            ? { pathname, params }
            : pathname,
          AT_ONCE,
        );
    }
  }, [sending, router]);
  // Only a change of lesson waits: within one, the page shows each move in
  // its first render (the deferred one that follows shows the same game), so
  // the board never shows a move late or stops taking moves meanwhile.
  // The start loads nothing, so a game that leaves its lesson for it (a side
  // swapped, or Back to `/`) shows at once.
  const deferred = useDeferredValue(game);
  const shownSide = useDeferredValue(side);
  const deferredGuiding = guidingOf(index, shownSide, deferred, at);
  const pending = picked !== undefined && !sameLessons(deferredGuiding, guiding);
  // A pick is a move played on the position shown: the game's next move after
  // it. (Forward to a game one move on along the line the page shows names
  // that move too, the one that led there.)
  const pendingMove =
    pending &&
    game.ply === deferred.ply + 1 &&
    startsWith(game.moves, deferred.moves.slice(0, deferred.ply))
      ? game.moves[deferred.ply]
      : undefined;
  const held: Dispatch<GameAction> = (action) => {
    if (!isInput(action)) dispatch(action);
  };
  const store: GameStore = pending ? [deferred, held] : [game, dispatch];
  const [shown] = store;
  const shownGuiding = pending ? deferredGuiding : guiding;
  return {
    store,
    /**
     * The game played elsewhere that the page's game started from, while the board holds
     * exactly that game's moves: stepping through them keeps it, and a move
     * that changes the line drops it until the line is that game again.
     */
    played: playedHere(played, shown.moves),
    /** The guides the page's game goes through, with the lesson it shows. */
    guiding: shownGuiding,
    /** The lesson the page's game plays. */
    lesson: lessonIn(shownGuiding),
    /** The side the page's game is played from. */
    side: pending ? shownSide : side,
    /** The learner plays as `next` from now on: its start, unless that is the side already. */
    playAs: (next: Color) => {
      if (next === side) return;
      // The setting holds it now; `pageSide` holds an address's side until saved.
      setPageSide(undefined);
      settingsDispatch({ type: 'chosen', choice: { side: next } });
      dispatch({ type: 'newGame', moves: [] });
    },
    /**
     * The game has moved on to a lesson the page doesn't show yet: it's
     * loading, and the page offers no moves.
     */
    pending,
    /** The move that picked the lesson loading, played on the position the page shows. */
    pendingMove,
    /**
     * A set is on its way: a navigation now is the address catching up with
     * the game in its own entry, which loads nothing. The router sends a set
     * in a transition too, so this alone tells it from Back or Forward.
     */
    settingParams: synced.sent.some((sent) => sent.how === 'set'),
  };
}

/** Where `moves` were played, while they are the game played elsewhere (`played`). */
const playedHere = (played: PlayedGame | undefined, moves: readonly string[]) =>
  played && sameLine(played.moves, moves) ? played : undefined;

/** Every start param cleared, for a set to clear those it doesn't name. */
const CLEARED_START = clearedParams(START_PARAMS);
/** The opportunity cleared too, for a set that names none. */
const CLEARED_PARAMS = clearedParams([...START_PARAMS, 'opportunity']);

/**
 * The address to send so it follows the game, from the one it is bound for
 * (the last send on its way, else the one it has): the lesson the game picks;
 * in an opportunity's, the game itself (`shownAddress`), since its key means
 * nothing without it; else the variation or moves dropped once a move leaves
 * their line (so the same link starts it afresh).
 */
function nextSend(
  index: LessonIndex<LessonId>,
  { at, sent }: Synced,
  side: Color,
  picked: LessonId | undefined,
  game: GameState,
  played: PlayedGame | undefined,
): Send | undefined {
  const inFlight = sent.at(-1);
  const bound: Address = inFlight ?? at;
  const { opportunity } = bound;
  if (opportunity !== undefined) {
    // One entry throughout, even into a lesson picked from `/`: Back from it returns to the game
    // it was opened from. It is its address's side's: the other's game drops it.
    const shows =
      sideOf(index, bound) === side
        ? shownAddress(opportunity, game, side, picked, played)
        : { address: picked };
    if (picked !== bound.address) return { ...shows, how: 'replace' };
    return inFlight || sameAddress(bound, shows) ? undefined : { ...shows, how: 'set' };
  }
  const opens = opensAt(index, bound);
  if (picked !== bound.address) {
    // A link to a game under another address than the one its moves pick, a lesson or `/`: its
    // moves stay, so a reload shows it. A lesson says the side; `/` names it.
    if (bound.moves && opens && sameLine(game.moves, opens)) {
      const named = picked === undefined ? side : undefined;
      return { ...bound, variation: undefined, side: named, address: picked, how: 'replace' };
    }
    // Back from a pick returns to the start, unless the start's own moves
    // pick it: there Back would only pick it again, so the lesson takes its place.
    const startPicks = opens !== undefined && lessonOf(index, side, opens) === picked;
    return bound.address === undefined && picked !== undefined && !startPicks
      ? { address: picked, how: 'push' }
      : { address: picked, how: 'replace' };
  }
  // Within the lesson, every send is a set. It waits for any send on its way, as it would land
  // on the address being left; once that arrives, the set names the game as it is then.
  if (inFlight) return undefined;
  return opens !== undefined && !sameLine(game.moves, opens)
    ? { address: picked, how: 'set' }
    : undefined;
}

/**
 * An opportunity's address, in `lesson` or before one is picked, naming the
 * game it shows: its moves, the move shown, and where it was played while
 * the board holds that game.
 */
const shownAddress = (
  opportunity: PositionKey,
  { moves, ply }: GameState,
  side: Color,
  lesson: LessonId | undefined,
  played: PlayedGame | undefined,
) => ({
  address: lesson,
  ...opportunityHref(opportunity, moves, ply, side, lesson, playedHere(played, moves)).params,
});

/**
 * What the learner does on the board, made on the position the page shows:
 * applied to a newer game, it would act on another position. An opponent's
 * reply names the position it answers, and a retry only asks the newer
 * game's opponent again, so neither is held.
 */
const isInput = (action: GameAction) => action.type === 'move' || action.type === 'goto';

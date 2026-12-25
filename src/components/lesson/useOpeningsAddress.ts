import { useLocalSearchParams, useRoute, useRouter } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';

import type { BackStep } from '@/components/BackButton';
import { savedAt } from '@/opportunity/saved';
import { useEverySavedSetup } from '@/resources/savedSetups';
import type { OriginParams } from '@/review/address';

/**
 * An address's params, as the URL has them: a lesson's id, and a variation to
 * open or moves to start from, maybe shown at an earlier move and, at the
 * start, from a side, and maybe played elsewhere (`positionHref`). A type, as
 * `useLocalSearchParams` takes no interface.
 */
export type OpeningsParams = OriginParams & {
  readonly id?: string;
  readonly variation?: string;
  /** The moves (UCI, separated by spaces) the game starts having played: "Play on from here". */
  readonly moves?: string;
  /** The move of `moves` the game is shown at, when not their last: a shared position. */
  readonly ply?: string;
  /** The side the game is played from, at the start (a lesson's address has its own). */
  readonly side?: string;
  /**
   * The opportunity the learner opened from the list (its row's `next`
   * position key), with `moves` the game it shows: Back returns to the game before it.
   */
  readonly opportunity?: string;
};

/** A route as far as the address needs it. */
interface Route {
  readonly key?: string;
  readonly params?: OpeningsParams;
  readonly state?: Routes;
}

/** A navigator's state, as far as its routes and the focused one. */
interface Routes {
  readonly index?: number;
  readonly routes: readonly Route[];
}

/** The state of the navigator that `root`'s route `key` holds, if it has any yet. */
const childState = (root: Routes, key: string) =>
  root.routes.find((route) => route.key === key)?.state;

/** Where a navigator's focused route is in its routes. */
const focusedAt = ({ index, routes }: Routes) => index ?? routes.length - 1;

/** The route focused in the navigator that `root`'s route `key` holds. */
export function focusedRoute(root: Routes, key: string): Route | undefined {
  const own = childState(root, key);
  return own?.routes[focusedAt(own)];
}

/**
 * The address of the openings layout's focused route, read from the layout's
 * own navigator, so a screen pushed in front (free play) doesn't change it.
 *
 * `entry` is the history entry: the route's key. A push, a replace or Back
 * changes it; only a change of variation or moves keeps it (the game dropping one, or
 * a link to the lesson already open naming one). The params are the route's
 * own: the layout's (`useLocalSearchParams`) keep the first address's lesson
 * after a replace to `/`. Before the navigator has state (the first render,
 * and the static export) they come from the URL.
 *
 * At the start, an opportunity with no entry under it names a saved set-up or
 * nothing: the finder's there are kept nowhere, so a reload leaves none to open.
 */
export function useOpeningsAddress() {
  const { key } = useRoute();
  const route = useNavigationState((root) => focusedRoute(root, key));
  const opened = useOpenedOver();
  const saved = useEverySavedSetup();
  const url = useLocalSearchParams<OpeningsParams>();
  const {
    id,
    variation,
    moves,
    ply,
    side,
    opportunity,
    white,
    black,
    from,
    result,
  }: OpeningsParams = route ? (route.params ?? {}) : url;
  const opens =
    id !== undefined ||
    opened ||
    (opportunity !== undefined && savedAt(saved, opportunity).length > 0);
  return {
    entry: route?.key,
    params: {
      id,
      variation,
      moves,
      ply,
      side,
      opportunity: opens ? opportunity : undefined,
      white,
      black,
      from,
      result,
    },
  };
}

/** Whether the focused route is an opportunity's with an entry under it, the game it was opened from. */
function useOpenedOver(): boolean {
  const { key } = useRoute();
  return useNavigationState((root) => {
    const own = childState(root, key);
    if (!own) return false;
    const at = focusedAt(own);
    return at > 0 && own.routes[at].params?.opportunity !== undefined;
  });
}

/**
 * The header's back button for an opportunity opened from the list
 * (`opportunityHref`): back to the entry underneath, the game as the learner
 * left it (`useOpeningsGame`), as the browser's Back and Android's go. Undefined
 * with no entry under it, such as after a reload. Call it from the openings
 * layout or a component the layout draws itself (`LessonPage`), as
 * `useOpeningsAddress`: not from a route under its `Slot`, whose own key
 * holds no navigator.
 */
export function useBackFromOpportunity(): BackStep | undefined {
  const router = useRouter();
  const opened = useOpenedOver();
  // The router's Back, which pops this navigator's entry, not the layout from the root stack (`useBack`).
  return opened ? { label: 'Back to the game before', onPress: () => router.back() } : undefined;
}

/**
 * Closes the opportunity the address opened (`opportunityHref`): back to the
 * entry underneath (`useBackFromOpportunity`), or with none, as after a
 * reload, the list in its place. Call it where `useBackFromOpportunity` may be.
 */
export function useCloseOpportunity(): () => void {
  const router = useRouter();
  const back = useBackFromOpportunity();
  return back?.onPress ?? (() => router.setParams({ opportunity: undefined }));
}

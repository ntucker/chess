import {
  type Href,
  type ImperativeRouter,
  router,
  unstable_useIsNavigating,
  useNavigation,
} from 'expo-router';
import { type MouseEvent, startTransition } from 'react';
import type { GestureResponderEvent } from 'react-native';

/**
 * Navigation to a page that loads first, such as another lesson: outside a
 * transition, so the address moves at once and the page shows that it is
 * loading, rather than the page being left staying up until then.
 */
export const AT_ONCE = { inTransition: false } as const;

/**
 * Puts every navigation in a transition (`AT_ONCE` opts one out), so it never
 * blocks input and the page being left keeps what it shows until the next is
 * ready. The app's entry (`index.ts`) calls it before Expo Router first
 * renders, which is when the router reads it. Set any later, as from a
 * layout's effect, the change re-renders the router while the page is still
 * hydrating, and on the web the home page can then stay loading forever.
 */
export function runNavigationInTransitions() {
  router.setTransitionMode('always');
}

/**
 * Back to the page underneath, which a stack keeps as the learner left it,
 * then on to `next` there when given, such as another line picked from the
 * list: Back then returns to the game left there, not to this page. With
 * nothing underneath, as after a reload, `next ?? fallback` replaces this
 * page. A move on goes at once, the back with it, so neither waits for the
 * other in a transition.
 */
export function goBack(router: ImperativeRouter, fallback: Href, next?: Href) {
  if (!router.canGoBack()) router.replace(next ?? fallback, AT_ONCE);
  else if (next === undefined) router.back();
  else {
    router.back(AT_ONCE);
    router.push(next, AT_ONCE);
  }
}

/** The root stack's route holding the openings page at `/` and every lesson (`src/app/(openings)/`). */
export const OPENINGS_ROUTE = '(openings)';

/**
 * Home, from a page that can't start over: back down the root stack to the
 * nearest openings page, as the learner left it (its own logo then starts
 * over), or with none underneath, as after a reload, the start in this
 * page's place. It finds the openings page in the page's own navigator, the
 * root stack. It does nothing while a navigation is under way, as
 * `usePushUnlessNavigating` pushes nothing: a second press would pop again.
 * The app's failure page took the root stack's place, the pages in it gone, so
 * there it opens a new start.
 */
export function useGoHome() {
  const navigation = useNavigation();
  const navigating = useNavigating();
  return () => {
    if (navigating) return;
    const { routes, index } = navigation.getState()!;
    // The nearest under this page: a game played on from a review sits above an older one.
    const home = routes.slice(0, index).findLastIndex((route) => route.name === OPENINGS_ROUTE);
    if (home >= 0) router.dismiss(index - home);
    else router.replace('/', AT_ONCE);
  };
}

/**
 * A header back button's press: back to the page under this one, as
 * `goBack` goes, but past any history this page keeps of its own, such as
 * the lines a lesson's page moved through, which the router's Back steps
 * through first. It pops the page from the navigator holding it, which for
 * every page is the root stack. Like the router's, the pop runs in a
 * transition. With nothing underneath, `fallback` replaces this page.
 */
export function useBack(fallback: Href) {
  const navigation = useNavigation();
  return () => {
    if (navigation.canGoBack()) startTransition(() => navigation.goBack());
    else router.replace(fallback, AT_ONCE);
  };
}

/**
 * Whether a navigation is under way, so the page on screen may be one being
 * left: in a transition, it stays up until the next is ready. Expo Router
 * marks it unstable (`unstable_useIsNavigating`): check it on an upgrade.
 */
export const useNavigating = unstable_useIsNavigating;

/**
 * `router.push`, from a page that may be one being left: while a navigation
 * is under way it pushes nothing, whatever the target. A button stays up
 * until the page it opens is ready, so a second tap would push that page
 * again, and Back would show it once more. Expo Router queues each push with
 * an urgent update (its transition starts after), which React commits before
 * the next tap, so the second tap's handler sees the first's navigation.
 * `router.setParams`, which a move within a lesson sends (`useOpeningsGame`),
 * skips that queue: such a move is no navigation here, so it blocks no push.
 */
export function usePushUnlessNavigating() {
  const navigating = useNavigating();
  return (href: Href) => {
    if (!navigating) router.push(href);
  };
}

/** A tap, or a left click with no modifier key: other clicks open `href` as the browser does. */
const isPlainPress = (event: MouseEvent<HTMLAnchorElement> | GestureResponderEvent) =>
  !('button' in event) ||
  (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey);

/** A link's press that goes with `go` in place of the link's own navigation on a plain press. */
export const onPlainPress =
  (go: () => void) => (event: MouseEvent<HTMLAnchorElement> | GestureResponderEvent) => {
    if (!isPlainPress(event)) return;
    event.preventDefault();
    go();
  };

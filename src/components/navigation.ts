import {
  type Href,
  type ImperativeRouter,
  router,
  unstable_useIsNavigating,
  useNavigation,
} from 'expo-router';
import { startTransition, useLayoutEffect } from 'react';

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

/** Whether a navigation was under way at the last commit, as `NavigationWatch` keeps it. */
let navigating = false;

/**
 * Keeps whether a navigation is under way for `pushUnlessNavigating`, so the
 * screens that push needn't read it and redraw on every navigation (each
 * move sets the address's params). Render it once, beside the root stack:
 * like Expo Router's `router`, it serves the app's one navigation container.
 */
export function NavigationWatch() {
  const now = useNavigating();
  useLayoutEffect(() => {
    navigating = now;
  }, [now]);
  useLayoutEffect(
    () => () => {
      navigating = false;
    },
    [],
  );
  return null;
}

/**
 * `router.push`, from a page that may be one being left: while a navigation
 * is under way it pushes nothing, whatever the target. A button stays up
 * until the page it opens is ready, so a second tap would push that page
 * again, and Back would show it once more. Expo Router queues each push with
 * an urgent update, outside the transition, which React commits before the
 * next tap: the second tap sees the first's navigation.
 */
export function pushUnlessNavigating(href: Href) {
  if (!navigating) router.push(href);
}

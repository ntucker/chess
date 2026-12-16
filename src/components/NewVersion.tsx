import { AsyncBoundary } from '@data-client/react';
import { Button, Stack } from '@reactive/silk-native';
import { use } from 'react';
import { StyleSheet } from 'react-native';

import { StatusHeadline } from '@/components/GameStatus';
import { BoardColumnPlaceholder, Stage } from '@/components/Stage';
import {
  explainLoadFailure,
  NEW_VERSION,
  NewVersionError,
  reload,
  reloadHome,
} from '@/files/newVersion';

/**
 * The page in place of one that couldn't load because a newer deploy removed
 * a file it needed: the stage with an empty board, and a reload. `detail`
 * says what reloading brings back.
 */
export function NewVersionPage({ detail }: { readonly detail: string }) {
  return (
    <ReloadPage tab="New version" eyebrow="Site updated" title={NEW_VERSION} detail={detail} />
  );
}

/**
 * A screen that failed, in place of the whole app: NewVersionPage when the
 * site has a newer build than the page (which is why a file the screen loads
 * late, such as a lesson, goes missing), or else the error with a reload.
 * Shows nothing while it checks the site, which only an Error needs.
 */
export function ScreenFailure({ error }: { readonly error: unknown }) {
  // A file that failed to load rejects with an Error, so nothing else can mean
  // a new build. AsyncBoundary would also drop a falsy throw.
  if (!(error instanceof Error)) return <ScreenErrorPage error={error} />;
  return (
    <AsyncBoundary fallback={null} errorComponent={ScreenErrorPage}>
      <NewVersionOrThrow error={error} />
    </AsyncBoundary>
  );
}

function NewVersionOrThrow({ error }: { readonly error: Error }) {
  if (!(use(explainOnce(error)) instanceof NewVersionError)) throw error;
  return <NewVersionPage detail="Reload to get it. Your settings and lesson progress stay." />;
}

/** Any other failure of a screen: an Error's message or a thrown string. */
function ScreenErrorPage({ error }: { readonly error: unknown }) {
  const said = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return (
    <ReloadPage
      tab="Error"
      eyebrow="Opening Night"
      title="Curtain stays down."
      detail={said || 'Something went wrong.'}
    />
  );
}

/** The stage with an empty board, a headline and a reload; `tab` names the browser tab. */
function ReloadPage({
  tab,
  eyebrow,
  title,
  detail,
}: {
  readonly tab: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly detail: string;
}) {
  return (
    <Stage
      title={`${tab} · Opening Night`}
      // On the web, Home loads afresh: a move within the app leaves up a failure shown in the app's
      // place (the root's error boundary), and only a load gets a newer build. Native has no load.
      header={process.env.EXPO_OS === 'web' ? { onHome: reloadHome } : undefined}
      board={<BoardColumnPlaceholder />}
      program={
        <Stack gap="4" align="start" style={styles.program}>
          <StatusHeadline eyebrow={eyebrow} title={title} detail={detail} />
          <Button onPress={reload}>Reload</Button>
        </Stack>
      }
    />
  );
}

/** `use` needs the same promise on every render that asks. */
const explained = new WeakMap<Error, Promise<unknown>>();
function explainOnce(error: Error) {
  let explaining = explained.get(error);
  if (!explaining) explained.set(error, (explaining = explainLoadFailure(error)));
  return explaining;
}

const styles = StyleSheet.create({
  program: { minHeight: 200 },
});

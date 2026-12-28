import {
  AsyncBoundary,
  type EndpointInterface,
  useController,
  useLoading,
} from '@data-client/react';
import { Spinner, Text } from '@reactive/silk-native';
import { type ReactNode, useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconActions } from '@/components/IconActions';
import type { GameSite } from '@/game/origin';

/**
 * `site`'s answer to `ask` about `arg`, which `children` read: a spinner
 * while it comes, and why not when it can't, with a press to ask again.
 */
export function SiteAnswer<A>({
  site,
  ask,
  arg,
  children,
}: {
  readonly site: GameSite;
  readonly ask: EndpointInterface<(arg: A) => Promise<unknown>>;
  readonly arg: A;
  readonly children: ReactNode;
}) {
  const ctrl = useController();
  // Asks again before showing the answer: the store keeps a failure a moment
  // (`errorExpiryLength`), which a remount alone would show again.
  const Failure = useCallback(
    ({ error, resetErrorBoundary }: { error: Error; resetErrorBoundary: () => void }) => (
      <LookupFailure
        site={site}
        error={error}
        retry={() =>
          ctrl
            .fetch(ask, arg)
            .catch(() => {})
            .finally(resetErrorBoundary)
        }
      />
    ),
    [ctrl, site, ask, arg],
  );
  return (
    <AsyncBoundary fallback={<Waiting site={site} />} errorComponent={Failure}>
      {children}
    </AsyncBoundary>
  );
}

function Waiting({ site }: { readonly site: GameSite }) {
  return (
    <View style={styles.waiting}>
      <Spinner tone="accent" label={`Asking ${site}`} />
    </View>
  );
}

/**
 * Why `site` gave nothing, with a press to `retry`, and a spinner while it
 * asks again, since a site that doesn't answer takes `siteAnswer`'s whole limit.
 */
export function LookupFailure({
  site,
  error,
  retry,
}: {
  readonly site: GameSite;
  readonly error: Error;
  readonly retry: () => Promise<void>;
}) {
  const [askAgain, asking] = useLoading(retry);
  if (asking) return <Waiting site={site} />;
  return (
    <Reason text={error.message}>
      <IconActions
        actions={[{ icon: 'refresh', tip: 'Try again', onPress: () => void askAgain() }]}
      />
    </Reason>
  );
}

/** A line in place of games, saying why there are none. */
export function Reason({
  text,
  children,
}: {
  readonly text: string;
  readonly children?: ReactNode;
}) {
  return (
    <View style={styles.reason}>
      <Text role="body" tone="secondary" style={styles.reasonText}>
        {text}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', paddingVertical: 16 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingLeft: 12 },
  reasonText: { flex: 1 },
});

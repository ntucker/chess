import { useSuspense } from '@data-client/react';
import { Stack, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import type { LichessAccount } from '@/accounts/accounts';
import { InnerScroll } from '@/components/InnerScroll';
import { Reason, SiteAnswer } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { useLichessSignIn } from '@/lichess/useLichessSignIn';
import { PROFILE_SPEEDS } from '@/profile/profile';
import { getFollowing } from '@/resources/following';
import { listed } from '@/words';

import { PersonRow, usePersonRowHeight } from './PersonRow';
import { SiteRow } from './SiteRow';

/** The most people drawn at once: past these, typing part of a name finds the rest. */
const SHOWN = 50;

interface Props {
  /** Only people with this in their name; all of them, when empty. */
  readonly typed: string;
  /** Whether a player can be picked elsewhere already, so the list leaves them out. */
  readonly isKnown: (name: string) => boolean;
  readonly onFound: (name: string, rating: number | undefined) => void;
}

/**
 * The players `account` follows on lichess, to pick one without typing a
 * name, or a row that signs in where the app may not ask lichess for them:
 * signed out, or signed in before it asked for that.
 */
export function Followed({
  account,
  ...props
}: Props & { readonly account: LichessAccount | undefined }) {
  if (!account) return <SignInRow about="Sign in to pick from them" />;
  return (
    // Another sign-in starts over, rather than show what the last one failed with.
    <SiteAnswer key={account.token} site="lichess" ask={getFollowing} arg={account}>
      <Players account={account} {...props} />
    </SiteAnswer>
  );
}

function Players({
  account,
  typed,
  isKnown,
  onFound,
}: Props & { readonly account: LichessAccount }) {
  const following = useSuspense(getFollowing, account);
  const rowHeight = usePersonRowHeight();
  if (!following.allowed) return <SignInRow about="Sign in once more to pick from them" />;
  if (!following.players.length) return <Reason text="You follow nobody on lichess yet." />;
  const part = typed.toLowerCase();
  const matching = following.players.filter(
    ({ name }) => name.toLowerCase().includes(part) && !isKnown(name),
  );
  if (!matching.length) return null;
  const more = matching.length - SHOWN;
  return (
    <Stack gap="1">
      <View style={styles.heading}>
        <SiteMark site="lichess" />
        <Text role="caption" tone="secondary">
          You follow
        </Text>
      </View>
      <InnerScroll
        accessibilityLabel="Players you follow on lichess"
        // Three people and half of the next, which says there are more; then it scrolls.
        style={[styles.players, { maxHeight: 3.5 * rowHeight }]}
      >
        {matching.slice(0, SHOWN).map(({ name, rating }) => {
          const about = rating ? String(rating) : `No ${listed(PROFILE_SPEEDS, 'or')} rating`;
          return (
            <PersonRow
              key={name}
              name={name}
              about={about}
              accessibilityLabel={`Practise against ${name}, whom you follow on lichess: ${about}`}
              onPress={() => onFound(name, rating)}
            />
          );
        })}
        {more > 0 ? <Reason text={`${more} more: type part of a name.`} /> : null}
      </InnerScroll>
    </Stack>
  );
}

function SignInRow({ about }: { readonly about: string }) {
  const { signIn, state } = useLichessSignIn();
  return (
    <SiteRow site="lichess">
      <PersonRow
        name="People you follow on lichess"
        about={state === 'failed' ? 'Signing in failed. Press to try again.' : about}
        disabled={!signIn || state === 'signing-in'}
        onPress={() => void signIn?.()}
      />
    </SiteRow>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4 },
  players: { flexGrow: 0 },
});

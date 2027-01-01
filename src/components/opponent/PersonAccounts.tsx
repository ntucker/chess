import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import type { Speed } from '@/import/game';
import { gameNoun, gamesAt, pacesOf } from '@/profile/person';
import {
  PRETRAINED,
  PROFILE_SPEEDS,
  type ProfileGames,
  profileKey,
  profileRating,
} from '@/profile/profile';
import { type PersonProfile, type Profile, useProfileLoading } from '@/resources/profiles';
import { listed, plural } from '@/words';

/**
 * What is known of a person: each account's rating and how many of its games
 * are here, of those at one time format alone where only they count.
 */
export function PersonAccounts({
  person: { accounts },
  speed,
  marked = false,
}: {
  readonly person: PersonProfile;
  /** The time format whose games alone count. */
  readonly speed?: Speed;
  /** Each account's site shows, where nothing around says it. */
  readonly marked?: boolean;
}) {
  return (
    <View style={styles.accounts}>
      {accounts.map((account) => (
        <AccountGames key={profileKey(account)} account={account} speed={speed} marked={marked} />
      ))}
    </View>
  );
}

/** Why the games of any of a person's accounts stopped loading, if they did. */
export function LoadFailures({ person }: { readonly person: PersonProfile }) {
  return person.accounts.map((account) => (
    <AccountFailure key={profileKey(account)} account={account} />
  ));
}

function AccountFailure({ account }: { readonly account: Profile }) {
  const { error, retry } = useProfileLoading(account);
  return error && account.site !== PRETRAINED ? (
    <LookupFailure site={account.site} error={error} retry={retry} />
  ) : null;
}

/** An account's rating and games, after its site's mark if `marked`. */
function AccountGames({
  account,
  speed,
  marked,
}: {
  readonly account: Profile;
  readonly speed: Speed | undefined;
  readonly marked: boolean;
}) {
  const { site, name, complete } = account;
  const games = gamesAt(account.games, speed);
  const rating = profileRating(games);
  const { loading } = useProfileLoading(account);
  const known =
    complete && !games.length
      ? [`No ${speed ?? listed(PROFILE_SPEEDS, 'or')} games`]
      : [rating, plural(games.length, 'game')];
  return (
    <View style={styles.account}>
      {marked && site !== PRETRAINED ? <SiteMark site={site} /> : null}
      <Tip
        tip={`${name} on ${site}. ${gamesTip({ games, rating, complete, speed })}`}
        style={styles.count}
      >
        <Text role="label" tone="secondary" style={styles.known}>
          {known.filter(Boolean).join(' · ')}
        </Text>
        {loading ? (
          <Spinner size="sm" tone="accent" label={`Loading ${name}'s games from ${site}`} />
        ) : (
          <InfoMark size={14} />
        )}
      </Tip>
    </View>
  );
}

/** An account's `games` by side and by pace: "65 as White and 65 as Black: 100 blitz and 30 rapid." By side alone where they are those at one `speed`. */
function gamesTip({
  games,
  rating,
  complete,
  speed,
}: Pick<ProfileGames, 'games' | 'complete'> & {
  readonly rating: number | undefined;
  readonly speed: Speed | undefined;
}) {
  const noun = gameNoun({ speed });
  if (!games.length) {
    return complete && !speed
      ? `Only ${listed(PROFILE_SPEEDS)} games count.`
      : `No ${noun}s here${complete ? '' : ' yet'}.`;
  }
  const white = games.filter(({ side }) => side === 'white').length;
  const sides = `${white} as White and ${games.length - white} as Black`;
  const counts = speed ? `${sides}.` : `${sides}: ${listed(pacesOf(games))}.`;
  return rating
    ? `Their latest ${speed ? `${speed} ` : ''}rating here is ${rating}. ${counts}`
    : counts;
}

const styles = StyleSheet.create({
  accounts: { gap: 6 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  known: { flexShrink: 1 },
});

import { useController } from '@data-client/react';
import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { HeaderButton, iconToEdge } from '@/components/HeaderButton';
import type { IconName } from '@/components/Icon';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import { sitesWithout } from '@/profile/person';
import {
  GAMES_STEP,
  hasWanted,
  idOf,
  MOST_GAMES,
  PROFILE_SPEEDS,
  type ProfileGames,
  profileKey,
  profileRating,
} from '@/profile/profile';
import {
  type PersonProfile,
  type Profile,
  useProfileLoading,
  wantMoreGames,
} from '@/resources/profiles';
import { useFontScale } from '@/theme/Narrow';
import { touchOverlap, touchTarget } from '@/theme/touch';
import { listed, plural } from '@/words';

/**
 * What is known of a person: each account's rating and how many of its games
 * are here, with more to load, and a way to forget them. One with an account
 * on one site can get another on the other, and one with both be split again.
 */
export function ProfileGamesLine({
  person,
  onJoin,
  onSplit,
  onRemove,
}: {
  readonly person: PersonProfile;
  /** The learner wants to add an account of theirs on a site they have none on. */
  readonly onJoin: () => void;
  readonly onSplit: () => void;
  readonly onRemove: () => void;
}) {
  const ctrl = useController();
  const { name, accounts } = person;
  const unfinished = accounts.filter((account) => !isFull(account));
  // Those not loading already: a site that is down holds back only its own.
  const ready = unfinished.filter(hasWanted);
  const missing = sitesWithout(person);
  const several = accounts.length > 1;
  const fontScale = useFontScale();
  return (
    <View>
      <View style={styles.line}>
        <View style={[styles.accounts, { flexBasis: ACCOUNT_WIDTH * fontScale }]}>
          {accounts.map((account) => (
            <AccountGames key={profileKey(account)} account={account} marked={several} />
          ))}
        </View>
        <View style={styles.actions}>
          {missing.length ? (
            <Action
              icon="link-outline"
              label={`Add ${name}'s ${listed(missing)} account`}
              tip={`Add ${name}'s ${listed(missing)} account, so the games from both count.`}
              onPress={onJoin}
            />
          ) : (
            <Action
              icon="unlink-outline"
              label={`Split ${name}'s accounts`}
              tip={`Split into ${listed(accounts.map((id) => `${id.name} on ${id.site}`))}.`}
              onPress={onSplit}
            />
          )}
          <Action
            icon="download-outline"
            label="Load older games"
            tip={olderTip(person, (ready.length ? ready : unfinished).length)}
            disabled={!ready.length}
            onPress={() => {
              for (const account of ready) void ctrl.fetch(wantMoreGames, idOf(account));
            }}
          />
          <Action
            icon="trash-outline"
            label={`Remove ${name}`}
            tip={`Remove ${name} and their games from this device.`}
            onPress={onRemove}
          />
        </View>
      </View>
      {accounts.map((account) => (
        <AccountFailure key={profileKey(account)} account={account} />
      ))}
    </View>
  );
}

/** An account's rating and games, after its site's mark where it is one of several (`marked`). */
function AccountGames({
  account,
  marked,
}: {
  readonly account: Profile;
  readonly marked: boolean;
}) {
  const { site, name, games, complete } = account;
  const { loading } = useProfileLoading(account);
  const known =
    complete && !games.length
      ? [`No ${listed(PROFILE_SPEEDS, 'or')} games`]
      : [profileRating(games), plural(games.length, 'game')];
  return (
    <View style={styles.account}>
      {marked ? <SiteMark site={site} /> : null}
      <Tip tip={`${name} on ${site}. ${gamesTip(account)}`} style={styles.count}>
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

/** Why an account's games stopped loading, if they did. */
function AccountFailure({ account }: { readonly account: Profile }) {
  const { error, retry } = useProfileLoading(account);
  return error ? <LookupFailure site={account.site} error={error} retry={retry} /> : null;
}

function Action({
  icon,
  label,
  tip,
  disabled = false,
  onPress,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly tip: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Tip tip={tip} focusable={disabled}>
      <HeaderButton
        icon={icon}
        iconSize={ICON}
        accessibilityRole="button"
        accessibilityLabel={label}
        disabled={disabled}
        style={styles.button}
        onPress={onPress}
      />
    </Tip>
  );
}

/** Whether no older game of an account can load: they have none, or the app keeps no more. */
const isFull = ({ complete, games }: ProfileGames) => complete || games.length >= MOST_GAMES;

/** What loading older games does, or why there are none to load: `older` of their accounts have some. */
function olderTip({ accounts, complete }: PersonProfile, older: number) {
  if (older) {
    return `Load ${GAMES_STEP} older games${older > 1 ? ' from each site' : ''}.`;
  }
  return complete
    ? 'Every game they have is here.'
    : `Their newest ${MOST_GAMES} games${accounts.length > 1 ? ' on a site' : ''} are here, the most the app keeps.`;
}

/** An account's games by side and by pace: "65 as White and 65 as Black: 100 blitz and 30 rapid." */
function gamesTip({ games, complete }: ProfileGames) {
  if (!games.length)
    return complete ? `Only ${listed(PROFILE_SPEEDS)} games count.` : 'No games here yet.';
  const rating = profileRating(games);
  const white = games.filter(({ side }) => side === 'white').length;
  const paces = PROFILE_SPEEDS.flatMap((speed) => {
    const count = games.filter((game) => game.speed === speed).length;
    return count ? [`${count} ${speed}`] : [];
  });
  const counts = `${white} as White and ${games.length - white} as Black: ${listed(paces)}.`;
  return rating ? `Rated ${rating} in their latest game. ${counts}` : counts;
}

/**
 * What an account's line needs, its site's mark and "2000 · 2000 games" included: where there is
 * less, the buttons go under it. On most phones the panel has just this much beside them.
 */
const ACCOUNT_WIDTH = 160;
/** The line's least height. */
const LINE = 36;
/** An action's icon. */
const ICON = 18;

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, minHeight: LINE },
  accounts: { flex: 1, minWidth: 0, gap: 6 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  known: { flexShrink: 1 },
  actions: {
    flexDirection: 'row',
    marginLeft: 'auto',
    marginVertical: touchOverlap(LINE),
    marginRight: iconToEdge(ICON),
  },
  button: { minWidth: touchTarget, minHeight: touchTarget },
});

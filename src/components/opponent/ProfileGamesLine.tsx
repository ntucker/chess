import { useController } from '@data-client/react';
import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import type { Speed } from '@/import/game';
import { gameNoun, gamesAt, pacesOf, sitesWithout } from '@/profile/person';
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
import { TOUCH_TARGET, touchOverlap } from '@/theme/touch';
import { listed, plural } from '@/words';

import { ACTION_ICON, PersonAction } from './PersonAction';
import { SpeedChoice } from './SpeedChoice';

/**
 * What is known of a person: each account's rating and how many of its games
 * are here, of those at `speed` alone where only they count, with that to
 * choose, more to load, and a way to forget them. One with an account on one
 * site can get another on the other, and one with both be split again.
 */
export function ProfileGamesLine({
  person,
  speed,
  onChoosing,
  onJoin,
  onSplit,
  onRemove,
}: {
  readonly person: PersonProfile;
  readonly speed: Speed | undefined;
  /** The paces to choose from open, over this and what holds it. */
  readonly onChoosing: (() => void) | undefined;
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
            <AccountGames
              key={profileKey(account)}
              account={account}
              speed={speed}
              marked={several}
            />
          ))}
        </View>
        <View style={styles.actions}>
          <SpeedChoice person={person} speed={speed} onOpen={onChoosing} />
          {missing.length ? (
            <PersonAction
              icon="link-outline"
              label={`Add ${name}'s ${listed(missing)} account`}
              tip={`Add ${name}'s ${listed(missing)} account, so the games from both count.`}
              onPress={onJoin}
            />
          ) : (
            <PersonAction
              icon="unlink-outline"
              label={`Split ${name}'s accounts`}
              tip={`Split into ${listed(accounts.map((id) => `${id.name} on ${id.site}`))}.`}
              onPress={onSplit}
            />
          )}
          <PersonAction
            icon="download-outline"
            label="Load older games"
            tip={olderTip(person, (ready.length ? ready : unfinished).length)}
            disabled={!ready.length}
            onPress={() => {
              for (const account of ready) void ctrl.fetch(wantMoreGames, idOf(account));
            }}
          />
          <PersonAction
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
      {marked ? <SiteMark site={site} /> : null}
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

/** Why an account's games stopped loading, if they did. */
function AccountFailure({ account }: { readonly account: Profile }) {
  const { error, retry } = useProfileLoading(account);
  return error ? <LookupFailure site={account.site} error={error} retry={retry} /> : null;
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

/**
 * What an account's line needs, its site's mark and "2000 · 2000 games" included: where there is
 * less, the buttons go under it. On most phones the panel has just this much beside them.
 */
const ACCOUNT_WIDTH = 160;
/** The line's least height. */
const LINE = 36;
/** How many buttons are beside the accounts, and the least width of each: a finger's target takes more where there is some. */
const ACTIONS = 4;
const ACTION_WIDTH = 36;

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, minHeight: LINE },
  accounts: { flex: 1, minWidth: 0, gap: 6 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  known: { flexShrink: 1 },
  actions: {
    flexDirection: 'row',
    marginLeft: 'auto',
    // Before the accounts do, whose own share of the room is 1.
    flexGrow: 1000,
    flexBasis: ACTIONS * ACTION_WIDTH,
    maxWidth: ACTIONS * TOUCH_TARGET,
    marginVertical: touchOverlap(LINE),
    // Half a button on and half an icon back, which ends the last icon where the line ends.
    transform: [{ translateX: `${100 / (2 * ACTIONS)}%` }, { translateX: -ACTION_ICON / 2 }],
  },
});

import { useController, useDLE } from '@data-client/react';
import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { accountNames, ownNames } from '@/accounts/accounts';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import type { Speed } from '@/import/game';
import {
  accountsOf,
  gameNoun,
  gamesAt,
  hasAccount,
  pacesOf,
  type PersonId,
  sitesWithout,
} from '@/profile/person';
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
import { getAccounts } from '@/resources/accounts';
import {
  type PersonProfile,
  type Profile,
  useProfileLoading,
  wantMoreGames,
} from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings } from '@/settings/SettingsProvider';
import { useFontScale } from '@/theme/Narrow';
import { TOUCH_TARGET, touchOverlap } from '@/theme/touch';
import { listed, plural } from '@/words';

import { ACTION_ICON, PersonAction } from './PersonAction';
import { SpeedChoice } from './SpeedChoice';

/**
 * What is known of a person: each account's rating and how many of its games
 * are here, of those at one time format alone where only they count, with more
 * to load, and a way to forget them. One to practise against also has that
 * format to choose, and can get another account on a site they have none on, or
 * be split again.
 */
export function ProfileGamesLine({
  person,
  against,
  onRemove,
}: {
  readonly person: PersonProfile;
  /** What only a person to practise against has; none for the learner's own names. */
  readonly against?: {
    /** The time format whose games alone count. */
    readonly speed: Speed | undefined;
    /** The paces to choose from open, over this and what holds it. */
    readonly onChoosing: (() => void) | undefined;
    /** The learner wants to add an account of theirs on a site they have none on. */
    readonly onJoin: () => void;
    readonly onSplit: () => void;
  };
  readonly onRemove: () => void;
}) {
  const ctrl = useController();
  const { name, accounts } = person;
  const unfinished = accounts.filter((account) => !isFull(account));
  // Those not loading already: a site that is down holds back only its own.
  const ready = unfinished.filter(hasWanted);
  const missing = sitesWithout(person);
  const removeTip = useRemoveTip(person);
  const several = accounts.length > 1;
  const fontScale = useFontScale();
  /** How many buttons are beside the accounts. */
  const actions = against ? 4 : 2;
  return (
    <View>
      <View style={styles.line}>
        <View style={[styles.accounts, { flexBasis: ACCOUNT_WIDTH * fontScale }]}>
          {accounts.map((account) => (
            <AccountGames
              key={profileKey(account)}
              account={account}
              speed={against?.speed}
              marked={several}
            />
          ))}
        </View>
        <View
          style={[
            styles.actions,
            {
              flexBasis: actions * ACTION_WIDTH,
              maxWidth: actions * TOUCH_TARGET,
              // Half a button on and half an icon back, which ends the last icon where the line ends.
              transform: [
                { translateX: `${100 / (2 * actions)}%` },
                { translateX: -ACTION_ICON / 2 },
              ],
            },
          ]}
        >
          {against && (
            <>
              <SpeedChoice person={person} speed={against.speed} onOpen={against.onChoosing} />
              {missing.length ? (
                <PersonAction
                  icon="link-outline"
                  label={`Add ${name}'s ${listed(missing)} account`}
                  tip={`Add ${name}'s ${listed(missing)} account, so the games from both count.`}
                  onPress={against.onJoin}
                />
              ) : (
                <PersonAction
                  icon="unlink-outline"
                  label={`Split ${name}'s accounts`}
                  tip={`Split into ${listed(accounts.map((id) => `${id.name} on ${id.site}`))}.`}
                  onPress={against.onSplit}
                />
              )}
            </>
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
            tip={removeTip}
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

/** What removing `person` does: their games go with them, unless something still needs them (`ProfileLoader`). */
function useRemoveTip(person: PersonId) {
  const { people, mine } = useSettings();
  const accounts = useDLE(getAccounts).data ?? {};
  const { name } = person;
  const theirs = accountsOf(person);
  const own = ownNames(mine, accounts);
  const both = theirs.filter((id) => own.some(isPerson(id)) && people.some(hasAccount(id)));
  if (both.length) {
    const kept = both.length < theirs.length ? `The games from ${both[0].site}` : 'The games';
    return `Remove ${name} here. ${kept} stay on this device, since ${both[0].name} is both you and someone you practise against.`;
  }
  if (accountNames(accounts).some((id) => id.site === 'lichess' && isPerson(id)(person)))
    return `Remove ${name}'s games from this device. While you are signed in, they load again the next time you open this page.`;
  return `Remove ${name} and their games from this device.`;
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
/** The least width of each button beside the accounts: a finger's target takes more where there is some. */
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
    marginVertical: touchOverlap(LINE),
  },
});

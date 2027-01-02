import { useController, useDLE } from '@data-client/react';

import { accountNames, ownNames } from '@/accounts/accounts';
import { accountsOf, hasAccount, type PersonId } from '@/profile/person';
import { isPretrained } from '@/profile/pretrained';
import { GAMES_STEP, hasWanted, idOf, MOST_GAMES, type ProfileGames } from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { type PersonProfile, wantMoreGames } from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings } from '@/settings/SettingsProvider';

/** Whether no older game of an account can load: they have none, or the app keeps no more. */
const isFull = ({ complete, games }: ProfileGames) => complete || games.length >= MOST_GAMES;

/** Loading `person`'s older games, where there are some and none load already (`load`), and what it does, or why it can't (`tip`). */
export function useOlderGames(person: PersonProfile) {
  const ctrl = useController();
  const unfinished = person.accounts.filter((account) => !isFull(account));
  // Those not loading already: a site that is down holds back only its own.
  const ready = unfinished.filter(hasWanted);
  return {
    tip:
      unfinished.length && !ready.length
        ? 'Waits for the games already asked for.'
        : olderTip(person, ready.length),
    load: ready.length
      ? () => {
          for (const account of ready) void ctrl.fetch(wantMoreGames, idOf(account));
        }
      : undefined,
  };
}

/** What loading older games does, or why there are none to load: `older` of their accounts have some. */
function olderTip({ accounts, complete }: PersonProfile, older: number) {
  if (older) {
    return `Load ${GAMES_STEP} older games${older > 1 ? ' from each site' : ''}.`;
  }
  return complete
    ? 'Every game they have is here.'
    : `Their newest ${MOST_GAMES} games${accounts.length > 1 ? ' on a site' : ''} are here, the most the app keeps.`;
}

/** What removing `person` does: their games go with them, unless something still needs them (`ProfileLoader`). */
export function useRemoveTip(person: PersonId) {
  const { people, mine } = useSettings();
  const accounts = useDLE(getAccounts).data ?? {};
  const { name } = person;
  if (isPretrained(person)) return `Remove ${name} from this device. You can download them again.`;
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

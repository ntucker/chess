import { useController, useDLE } from '@data-client/react';
import { Spinner, Stack } from '@reactive/silk-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { CHOSEN_RADIO, focusIn } from '@/components/focusIn';
import { InnerScroll } from '@/components/InnerScroll';
import { GAME_SITES } from '@/game/origin';
import { hasMouse } from '@/pointing';
import { hasAccount, sitesOf, sitesWithout } from '@/profile/person';
import {
  idOf,
  levelFor,
  type MetPlayer,
  type ProfileId,
  profileKey,
  profileRating,
} from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import {
  type PersonProfile,
  takeInProfile,
  usePerson,
  useProfileLoading,
} from '@/resources/profiles';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { listed } from '@/words';

import { Followed } from './Followed';
import { LoadFailures } from './PersonAccounts';
import { AddPersonChip, CHIP_GAP, PersonChip, PersonChips, useChipHeight } from './PersonChips';
import { PersonMenu } from './PersonMenu';
import { ProfileSearch } from './ProfileSearch';
import { TrainingProgress } from './Training';
import { usePlayAgainst } from './usePlayAgainst';

interface Props {
  /**
   * What holds this mustn't close by itself from here on: the search opens,
   * where a name takes typing, or closes, or a person's menu opens over it.
   */
  readonly onHold?: () => void;
}

/**
 * Who the opponent plays as: anyone, or a person from lichess or chess.com
 * whose games the device keeps, and a search to add one, by name or from those
 * the learner follows on lichess. A press on the one chosen opens what is known
 * of them and what can be done with them (`PersonMenu`); under the choice is
 * only what is going on: the search, games that don't load, a training.
 */
export function ProfileChoice({ onHold }: Props) {
  const { profile: chosen, people: known } = useSettings();
  const ctrl = useController();
  const dispatch = useSettingsDispatch();
  const playAgainst = usePlayAgainst();
  // Whoever was chosen as this opened comes first, in view; a choice made here moves nobody.
  const whose = chosen && profileKey(chosen);
  const [first] = useState(whose);
  const isFirst = (person: ProfileId) => Number(profileKey(person) === first);
  const people = [...known].sort((a, b) => isFirst(b) - isFirst(a));
  const person = usePerson(chosen);
  // What the search is for: another person, or another account of the one chosen, while they can get one.
  const [search, setSearch] = useState<'person' | 'account'>();
  const joining =
    search === 'account' && chosen && sitesWithout(chosen).length ? chosen : undefined;
  const searching = search === 'person' || !!joining;
  const chipHeight = useChipHeight();
  const { lichess } = useDLE(getAccounts).data ?? {};

  // Whose menu is open: it shows only while they are the one chosen.
  const [menuOf, setMenuOf] = useState<string>();
  const isMenuOpen = !!whose && menuOf === whose;
  const chosenChip = useRef<ComponentRef<typeof View>>(null);

  const chips = useRef<ComponentRef<typeof View>>(null);
  // What had the focus went away: a row found, or the person with their menu.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    focusIn(chips.current, CHOSEN_RADIO);
  }, [whose, searching]);

  const choose = (id: ProfileId | undefined) => {
    setSearch(undefined);
    setMenuOf(undefined);
    dispatch({ type: 'chosen', choice: { profile: id } });
  };
  const add = (player: MetPlayer) => {
    refocus.current = true;
    setSearch(undefined);
    if (joining) {
      dispatch({ type: 'accountJoined', id: joining, account: player.id });
      void takeInProfile(ctrl, player.id);
    } else {
      playAgainst(player);
    }
  };
  const toggleMenu = () => {
    onHold?.();
    setMenuOf(isMenuOpen ? undefined : whose);
  };
  const openSearch = (what: typeof search) => {
    onHold?.();
    setSearch(what);
  };
  return (
    <Stack gap="2">
      <View style={styles.choice}>
        <View style={styles.names}>
          <InnerScroll
            // Two rows of people and half of the next, which says there are more.
            maxHeight={2.5 * chipHeight + 2 * CHIP_GAP}
          >
            <PersonChips ref={chips} label="Who you play">
              <PersonChip chosen={!whose} onPress={() => choose(undefined)}>
                Anyone
              </PersonChip>
              {people.map((one) => {
                const id = profileKey(one);
                const isChosen = id === whose;
                return (
                  <PersonChip
                    key={id}
                    ref={isChosen ? chosenChip : undefined}
                    sites={hasNamesake(one, people) ? sitesOf(one) : undefined}
                    chosen={isChosen}
                    only={isChosen ? chosen?.speed : undefined}
                    menu={
                      isChosen
                        ? {
                            open: isMenuOpen,
                            hint: 'Opens their games and what to do with them',
                            mark: person && <LoadingMark {...person} />,
                          }
                        : undefined
                    }
                    onPress={() => (isChosen ? toggleMenu() : choose(idOf(one)))}
                  >
                    {one.name}
                  </PersonChip>
                );
              })}
            </PersonChips>
          </InnerScroll>
        </View>
        {/* Beside the names, so it stays in view however many there are. */}
        <AddPersonChip
          open={searching}
          label={searching ? `Stop adding ${joining ? 'an account' : 'a player'}` : 'Add a player'}
          named={!people.length && !searching}
          tip="Practise against a lichess or chess.com player: the opponent makes the moves they play."
          onPress={() => openSearch(searching ? undefined : 'person')}
        />
      </View>
      {person ? (
        <PersonMenu
          person={person}
          speed={chosen?.speed}
          open={isMenuOpen}
          onClose={() => setMenuOf(undefined)}
          anchor={chosenChip}
          onJoin={() => {
            refocus.current = !hasMouse();
            openSearch('account');
          }}
          onSplit={() => {
            const levels = person.accounts.map((account) => [
              profileKey(account),
              levelFor(account.site, profileRating(account.games)),
            ]);
            dispatch({ type: 'accountsSplit', id: person, levels: Object.fromEntries(levels) });
          }}
          onRemove={() => {
            refocus.current = true;
            // Their games go with them, unless they are the learner's own too (`ProfileLoader`).
            dispatch({ type: 'personRemoved', id: person });
          }}
        />
      ) : null}
      {joining ? (
        <>
          <Eyebrow numberOfLines={2}>
            {`${joining.name}'s ${listed(sitesWithout(joining))} account`}
          </Eyebrow>
          <ProfileSearch
            // Starts anew, from the new name, when another tab chooses someone else.
            key={`account ${whose}`}
            sites={sitesWithout(joining)}
            label={`${joining.name}'s ${listed(sitesWithout(joining))} name`}
            // Many have the same name on both, and a phone's keyboard would cover who has it.
            initial={joining.name}
            autoFocus={hasMouse()}
            pick={`Count as ${joining.name}:`}
            onFound={add}
          />
        </>
      ) : searching ? (
        <ProfileSearch
          key="person"
          sites={GAME_SITES}
          label="Player to practise against"
          // The people followed are there to pick, and a phone's keyboard would cover them.
          autoFocus={!lichess || hasMouse()}
          pick="Practise against"
          people={(typed) => (
            <Followed
              account={lichess}
              typed={typed}
              isKnown={(name) => people.some(hasAccount({ site: 'lichess', name }))}
              onFound={(name, rating) => add({ id: { site: 'lichess', name }, rating })}
            />
          )}
          onFound={add}
        />
      ) : person ? (
        <LoadFailures person={person} />
      ) : null}
      {/* Whoever is chosen or searched for, so it can be stopped. */}
      <TrainingProgress person={searching ? undefined : person} />
    </Stack>
  );
}

/**
 * That games of `name`'s are on their way from any of `accounts`, not where all
 * that miss some failed (`LoadFailures`). It asks account by account, each from
 * the one before, as `useProfileLoading` answers for one.
 */
function LoadingMark({
  name,
  accounts: [account, ...others],
}: Readonly<Pick<PersonProfile, 'name' | 'accounts'>>) {
  const { loading } = useProfileLoading(account);
  if (loading) return <Spinner size="sm" tone="accent" label={`Loading ${name}'s games`} />;
  return others.length ? <LoadingMark name={name} accounts={others} /> : null;
}

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignItems: 'flex-start', gap: CHIP_GAP },
  names: { flexShrink: 1 },
});

/** Whether another of `people` has the same name, so that their sites tell them apart. */
const hasNamesake = ({ name }: ProfileId, people: readonly ProfileId[]) =>
  people.filter((other) => other.name.toLowerCase() === name.toLowerCase()).length > 1;

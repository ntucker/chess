import { useController, useDLE } from '@data-client/react';
import { Stack } from '@reactive/silk-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { CHOSEN_RADIO, focusIn } from '@/components/focusIn';
import { InnerScroll } from '@/components/InnerScroll';
import { GAME_SITES } from '@/game/origin';
import { groupBy } from '@/group';
import { hasMouse } from '@/pointing';
import { hasAccount, sitesOf, sitesWithout } from '@/profile/person';
import { isPretrained } from '@/profile/pretrained';
import {
  idOf,
  levelFor,
  type MetPlayer,
  type ProfileId,
  profileKey,
  profileRating,
} from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { takeInProfile, usePerson, usePersonLoading } from '@/resources/profiles';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { listed } from '@/words';

import { Followed } from './Followed';
import { LoadFailures } from './PersonAccounts';
import { AddPersonChip, CHIP_GAP, PersonChip, PersonChips, useChipHeight } from './PersonChips';
import { PersonMenu } from './PersonMenu';
import { PlayerUpdate, PretrainedPlayers } from './Pretrained';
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
 * whose games the device keeps, and a search to add one: by name, from those
 * to download already trained, or from those the learner follows on lichess. A press on the one chosen opens what is known
 * of them and what can be done with them (`PersonMenu`); under the choice is
 * only what is going on: the search, games that don't load, a training, a newer
 * version of someone downloaded.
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
  // Those with one name, whom their sites tell apart.
  const namesakes = groupBy(people, nameKey);
  const person = usePerson(chosen);
  // Not while all that miss some failed: `LoadFailures` says so.
  const isLoading = usePersonLoading(person);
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
  // Another tab chose someone else: it stays closed should it choose them again.
  if (menuOf && !isMenuOpen) setMenuOf(undefined);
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
  const addDownloaded = (id: ProfileId, isWanted: boolean) => {
    if (!isWanted) {
      dispatch({ type: 'personAdded', id, level: undefined, waits: true });
      return;
    }
    refocus.current = true;
    setSearch(undefined);
    playAgainst({ id });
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
                    sites={namesakes.get(nameKey(one))!.length > 1 ? sitesOf(one) : undefined}
                    chosen={isChosen}
                    only={isChosen ? chosen?.speed : undefined}
                    menu={
                      isChosen
                        ? {
                            open: isMenuOpen,
                            hint: 'Opens their games and what to do with them',
                            isLoading,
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
          // There are people to pick, and a phone's keyboard would cover them.
          autoFocus={hasMouse()}
          pick="Practise against"
          people={(typed) => (
            <>
              <PretrainedPlayers
                // Starts over when another tab chooses someone, so a download still on its way here
                // joins the list without taking that choice's place.
                key={whose}
                typed={typed}
                isKnown={(id) => people.some(hasAccount(id))}
                onAdded={addDownloaded}
              />
              <Followed
                account={lichess}
                typed={typed}
                isKnown={(name) => people.some(hasAccount({ site: 'lichess', name }))}
                onFound={(name, rating) => add({ id: { site: 'lichess', name }, rating })}
              />
            </>
          )}
          onFound={add}
        />
      ) : person && isPretrained(person) ? (
        <PlayerUpdate id={idOf(person)} />
      ) : person ? (
        <LoadFailures person={person} />
      ) : null}
      {/* Whoever is chosen or searched for, so it can be stopped. */}
      <TrainingProgress person={searching ? undefined : person} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignItems: 'flex-start', gap: CHIP_GAP },
  names: { flexShrink: 1 },
});

const nameKey = ({ name }: ProfileId) => name.toLowerCase();

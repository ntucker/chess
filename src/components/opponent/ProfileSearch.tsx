import { useSuspense } from '@data-client/react';
import { Stack } from '@reactive/silk-native';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { NameInput, SETTLE_MS } from '@/components/sites/NameInput';
import { Reason, SiteAnswer } from '@/components/sites/SiteAnswer';
import { useSettled } from '@/components/useSettled';
import { type GameSite, sidePlayed } from '@/game/origin';
import { dayLabel, type ImportedGame } from '@/import/game';
import { partOfUsername, USERNAME } from '@/import/input';
import { type MetPlayer, PROFILE_SPEEDS } from '@/profile/profile';
import { PLAYER_GAMES } from '@/resources/imported';
import { useAppearInView } from '@/theme/Narrow';
import { listed } from '@/words';

import { PersonRow } from './PersonRow';
import { SiteRow } from './SiteRow';

interface Props {
  /** The sites asked for the name. */
  readonly sites: readonly GameSite[];
  /** What the empty box asks for. */
  readonly placeholder?: string;
  /** The box's name, for screen readers. */
  readonly label: string;
  /** A name the box starts with. */
  readonly initial?: string;
  /** What a row does with its player, before their name: "Practise against". */
  readonly pick: string;
  /** Whether the box takes the focus as it opens, which brings up a phone's keyboard. */
  readonly autoFocus: boolean;
  /** People to pick without asking the sites, under the box: those whose name has what is typed in it. */
  readonly people?: (typed: string) => ReactNode;
  /** Someone was picked: with their latest rating, when a game gives one. */
  readonly onFound: (player: MetPlayer) => void;
}

/**
 * A box for a player's name and, once typing stops, who has it on each of
 * `sites`, each a row that picks them: one name is often two people. All
 * of it comes into view as it opens and with each letter typed, from the box
 * down where it is too tall: a phone's keyboard leaves little room.
 */
export function ProfileSearch({
  sites,
  placeholder = `Their ${listed(sites, 'or')} name`,
  label,
  initial = '',
  pick,
  autoFocus,
  people,
  onFound,
}: Props) {
  const [typed, setTyped] = useState(initial);
  const name = typed.trim();
  const settled = useSettled(name, SETTLE_MS) === name;
  const [search, onLayout, keep] = useAppearInView();
  const type = (text: string) => {
    setTyped(text);
    keep();
  };
  return (
    <Stack ref={search} onLayout={onLayout} gap="1">
      <View style={styles.box}>
        <NameInput
          autoFocus={autoFocus}
          value={typed}
          onChangeText={type}
          invalid={settled && !(people ? partOfName : partOfUsername)(typed)}
          placeholder={placeholder}
          accessibilityLabel={label}
        />
      </View>
      {people?.(name)}
      {settled && USERNAME.test(name) ? (
        <Answers key={name.toLowerCase()} name={name} sites={sites} pick={pick} onFound={onFound} />
      ) : null}
    </Stack>
  );
}

/** Whether someone listed may have `typed` in their name, "Ned (bullet)" say, or some username may. */
const partOfName = (typed: string) => /^[\p{L}\d ()_-]*$/u.test(typed);

/** Each site's answer for `name`. */
function Answers({
  name,
  sites,
  pick,
  onFound,
}: Pick<Props, 'sites' | 'pick' | 'onFound'> & { readonly name: string }) {
  return (
    <Stack gap="1">
      {sites.map((site) => (
        <SiteRow key={site} site={site}>
          <SiteAnswer site={site} ask={PLAYER_GAMES[site]} arg={name}>
            <Found site={site} typed={name} pick={pick} onFound={onFound} />
          </SiteAnswer>
        </SiteRow>
      ))}
    </Stack>
  );
}

/** The player `site` has under the name typed: as they write it, their rating and their last game. */
function Found({
  site,
  typed,
  pick,
  onFound,
}: Pick<Props, 'pick' | 'onFound'> & { readonly site: GameSite; readonly typed: string }) {
  const games = useSuspense(PLAYER_GAMES[site], typed);
  const [latest] = games;
  if (!latest) return <Reason text="No games yet." />;
  const side = sidePlayed(latest.players, typed);
  const name = (side && latest.players[side]) ?? typed;
  const rating = latestRating(games, typed);
  const about = [rating, latest.date && `last game: ${dayLabel(latest.date, new Date())}`];
  return (
    <PersonRow
      name={name}
      about={about.filter(Boolean).join(' · ')}
      accessibilityLabel={`${pick} ${name} from ${site}`}
      onPress={() => onFound({ id: { site, name }, rating })}
    />
  );
}

/** `name`'s rating in the latest of `games` at a pace that counts (`PROFILE_SPEEDS`), else at any. */
function latestRating(games: readonly ImportedGame[], name: string) {
  const rated = games.flatMap(({ players, ratings, speed }) => {
    const side = sidePlayed(players, name);
    const rating = side && ratings[side];
    return rating ? [{ rating, speed }] : [];
  });
  const counts = rated.find(({ speed }) => speed && PROFILE_SPEEDS.includes(speed));
  return (counts ?? rated[0])?.rating;
}

const styles = StyleSheet.create({
  // The box grows along the row, as beside a mark on Import.
  box: { flexDirection: 'row' },
});

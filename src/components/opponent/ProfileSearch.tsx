import { useSuspense } from '@data-client/react';
import { Stack } from '@reactive/silk-native';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { NameInput, SETTLE_MS } from '@/components/sites/NameInput';
import { Reason, SiteAnswer } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { useSettled } from '@/components/useSettled';
import { GAME_SITES, type GameSite, sidePlayed } from '@/game/origin';
import { dayLabel, type ImportedGame } from '@/import/game';
import { blankOrUsername, USERNAME } from '@/import/input';
import { PROFILE_SPEEDS, type ProfileId } from '@/profile/profile';
import { PLAYER_GAMES } from '@/resources/imported';
import { useAppearInView } from '@/theme/Narrow';

import { PersonRow } from './PersonRow';

interface Props {
  /** Whether the box takes the focus as it opens, which brings up a phone's keyboard. */
  readonly autoFocus: boolean;
  /** People to pick without asking the sites, under the box: those whose name has what is typed in it. */
  readonly people: (typed: string) => ReactNode;
  /** Someone was picked: with their latest rating, when a game gives one. */
  readonly onFound: (id: ProfileId, rating: number | undefined) => void;
}

/**
 * A box for a player's name and, once typing stops, who has it on lichess and
 * on chess.com, each a row that picks them: one name is often two people.
 */
export function ProfileSearch({ autoFocus, people, onFound }: Props) {
  const [typed, setTyped] = useState('');
  const name = typed.trim();
  const settled = useSettled(name, SETTLE_MS) === name;
  return (
    <Stack gap="1">
      <View style={styles.box}>
        <NameInput
          autoFocus={autoFocus}
          value={typed}
          onChangeText={setTyped}
          invalid={settled && !blankOrUsername(typed)}
          placeholder="Their lichess or chess.com name"
          accessibilityLabel="Player to practise against"
        />
      </View>
      {people(name)}
      {settled && USERNAME.test(name) ? (
        <Answers key={name.toLowerCase()} name={name} onFound={onFound} />
      ) : null}
    </Stack>
  );
}

/** Each site's answer for `name`, all scrolled into view: a phone's keyboard leaves little room under the box. */
function Answers({ name, onFound }: Pick<Props, 'onFound'> & { readonly name: string }) {
  const [rows, onLayout] = useAppearInView();
  return (
    <Stack ref={rows} onLayout={onLayout} gap="1">
      {GAME_SITES.map((site) => (
        <View key={site} style={styles.site}>
          <SiteMark site={site} />
          <View style={styles.answer}>
            <SiteAnswer site={site} ask={PLAYER_GAMES[site]} arg={name}>
              <Found site={site} typed={name} onFound={onFound} />
            </SiteAnswer>
          </View>
        </View>
      ))}
    </Stack>
  );
}

/** The player `site` has under the name typed: as they write it, their rating and their last game. */
function Found({
  site,
  typed,
  onFound,
}: Pick<Props, 'onFound'> & { readonly site: GameSite; readonly typed: string }) {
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
      accessibilityLabel={`Practise against ${name} from ${site}`}
      onPress={() => onFound({ site, name }, rating)}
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
  site: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 4 },
  answer: { flex: 1, minWidth: 0 },
});

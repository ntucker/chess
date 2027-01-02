import { useController, useDLE } from '@data-client/react';
import { Button, Stack, Text } from '@reactive/silk-native';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { ExternalLink } from '@/components/ExternalLink';
import { IconActions } from '@/components/IconActions';
import { InnerScroll } from '@/components/InnerScroll';
import { Reason } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import type { GameSite } from '@/game/origin';
import { dayLabel } from '@/import/game';
import { pretrainedId, type PretrainedPlayer } from '@/profile/pretrained';
import { type ProfileId, profileKey } from '@/profile/profile';
import {
  downloadPlayer,
  getPlayers,
  type PlayerDownload,
  usePlayerDownload,
  usePlayerVersions,
} from '@/resources/players';
import { getSavedPlayer } from '@/resources/savedPlayers';
import { plural } from '@/words';

import { PersonRow, useListHeight } from './PersonRow';

/**
 * The players to download already trained, to pick one without typing a name:
 * those with `typed` in theirs who aren't picked elsewhere already. A press
 * downloads one, and then `onAdded` has them, `isWanted` if the learner
 * has neither closed the list, typed nor pressed another since.
 */
export function PretrainedPlayers({
  typed,
  isKnown,
  onAdded,
}: {
  readonly typed: string;
  readonly isKnown: (id: ProfileId) => boolean;
  readonly onAdded: (id: ProfileId, isWanted: boolean) => void;
}) {
  const ctrl = useController();
  const listHeight = useListHeight();
  const { data: players, error } = useDLE(getPlayers);
  // Whom the learner pressed last, until they type on or the list closes.
  const wanted = useRef<string>(undefined);
  useEffect(
    () => () => {
      wanted.current = undefined;
    },
    [typed],
  );
  if (error) {
    const askAgain = () => void ctrl.fetch(getPlayers).catch(() => {});
    return (
      <Reason text="The players to download didn't load.">
        <IconActions actions={[{ icon: 'refresh', tip: 'Try again', onPress: askAgain }]} />
      </Reason>
    );
  }
  const part = typed.toLowerCase();
  const matching = players?.filter(
    (player) => player.name.toLowerCase().includes(part) && !isKnown(pretrainedId(player)),
  );
  if (!matching?.length) return null;
  return (
    <Stack gap="1">
      <Text role="caption" tone="secondary" style={styles.caption}>
        Ready to download
      </Text>
      <InnerScroll accessibilityLabel="Players to download, already trained" maxHeight={listHeight}>
        {matching.map((player) => (
          <PlayerRow
            key={player.name}
            player={player}
            onPress={async () => {
              wanted.current = player.name;
              if (await downloadPlayer(ctrl, player)) {
                onAdded(pretrainedId(player), wanted.current === player.name);
              }
            }}
          />
        ))}
      </InnerScroll>
      <Text role="caption" tone="secondary" style={styles.caption}>
        Not endorsed by these players. For entertainment purposes only.
      </Text>
    </Stack>
  );
}

function PlayerRow({
  player,
  onPress,
}: {
  readonly player: PretrainedPlayer;
  readonly onPress: () => void;
}) {
  const download = usePlayerDownload(player);
  const { name, games, bytes } = player;
  const about =
    progressOf(download) ??
    `Trained on ${plural(games, 'game')} · ${(bytes / 1_000_000).toFixed(1)} MB`;
  return (
    <PersonRow
      name={name}
      about={about}
      accessibilityLabel={`Download ${name} to practise against: ${about}`}
      disabled={download?.percent !== undefined}
      onPress={onPress}
    />
  );
}

const FAILURES: Readonly<Record<NonNullable<PlayerDownload['failure']>, string>> = {
  noRoom: "There's no room for it, or the browser saves nothing here.",
  other: 'The download failed. Press to try again.',
};

/** How a download goes, or why it failed; undefined with nothing to say. */
function progressOf(download: PlayerDownload | undefined) {
  if (download?.percent !== undefined) return `Downloading · ${download.percent}%`;
  return download?.failure && FAILURES[download.failure];
}

/**
 * What there is to download for the pretrained player `id`, who is among the
 * people already: a newer version, or any, where the browser cleared theirs.
 */
export function PlayerUpdate({ id }: { readonly id: ProfileId }) {
  const ctrl = useController();
  const { saved, isKnown, newer } = usePlayerVersions(id);
  const download = usePlayerDownload(id);
  if (!isKnown || (saved && !newer)) return null;
  const isRunning = download?.percent !== undefined;
  return (
    <View style={styles.update}>
      <Text role="caption" tone="secondary" accessibilityRole="alert" style={styles.text}>
        {progressOf(download) ??
          (saved && newer
            ? `A newer ${id.name} is out, trained on ${plural(newer.games, 'game')}.`
            : `${id.name} is no longer on this device.`)}
      </Text>
      {newer && !isRunning ? (
        <Button size="sm" variant="outline" onPress={() => void downloadPlayer(ctrl, newer)}>
          {saved ? 'Update' : 'Download again'}
        </Button>
      ) : null}
    </View>
  );
}

/** What is known of the pretrained player `id`: whose games they learned from, each account a link, and which version this is. */
export function PretrainedOn({ id }: { readonly id: ProfileId }) {
  const { player } = useDLE(getSavedPlayer, id).data ?? {};
  if (!player) return null;
  const { version, date, games, accounts } = player;
  return (
    <View style={styles.known}>
      {accounts.map((account) => (
        <View key={profileKey(account)} style={styles.account}>
          <SiteMark site={account.site} />
          <Text role="label" tone="secondary" style={styles.text}>
            <ExternalLink
              url={PAGES[account.site] + account.name}
              label={`${account.name} on ${account.site}`}
            >
              {account.name}
            </ExternalLink>
          </Text>
        </View>
      ))}
      <Text role="label" tone="secondary">
        Trained on {plural(games, 'game')}
      </Text>
      <Text role="caption" tone="secondary">
        Version {version} · {dayLabel(date, new Date())}
      </Text>
    </View>
  );
}

/** Where each site has a player's page, by name. */
const PAGES: Readonly<Record<GameSite, string>> = {
  lichess: 'https://lichess.org/@/',
  'chess.com': 'https://www.chess.com/member/',
};

const styles = StyleSheet.create({
  caption: { paddingLeft: 10 },
  text: { flexShrink: 1 },
  update: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  known: { gap: 6 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});

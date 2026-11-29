import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Stack, Text, Textarea, useTheme } from '@reactive/silk-native';
import { useRouter } from 'expo-router';
import { type ComponentProps, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BrowserOnly } from '@/components/BrowserOnly';
import { HeaderButton } from '@/components/HeaderButton';
import { Page } from '@/components/Page';
import { PieceGlyph } from '@/components/PieceGlyph';
import { Tip } from '@/components/Tip';
import { type Color, colorName, opposite } from '@/game/replay';
import { dayLabel, gameFromPgn, type ImportedGame, scoreOf, type Speed } from '@/import/game';
import { reviewHref } from '@/review/address';
import { fonts } from '@/theme/theme';

const WEB = process.env.EXPO_OS === 'web';

/**
 * Import (/import): a box to paste a game into, and the game it reads, a
 * row that opens its review. `q` fills the box, as a link to the page can.
 * The export can't know `q`, so the page reads it in the browser.
 */
export function ImportPage({ q }: { readonly q?: string }) {
  return (
    <Page
      title="Import · Opening Night"
      header={{ place: { name: 'Import' }, back: { href: '/', label: 'Back to the board' } }}
      maxWidth={IMPORT_MAX}
    >
      <BrowserOnly fallback={<ImportBox text="" onText={() => {}} />}>
        <Importer initial={q ?? ''} />
      </BrowserOnly>
    </Page>
  );
}

/** The box and the game it reads (exported for its test). */
export function Importer({ initial }: { readonly initial: string }) {
  const [text, setText] = useState(initial);
  const game = gameFromPgn(text);
  return (
    <Stack gap="4" style={styles.content}>
      <ImportBox text={text} onText={setText} />
      {game ? <GameRow game={game} /> : null}
    </Stack>
  );
}

/** The box a game is pasted into, with Paste at its end, or Clear once it holds something. */
function ImportBox({
  text,
  onText,
}: {
  readonly text: string;
  readonly onText: (text: string) => void;
}) {
  // Only a browser can read the clipboard from a button: a phone pastes from the box's own menu.
  const paste =
    WEB && !text && navigator.clipboard?.readText
      ? () => navigator.clipboard.readText().then(onText, () => {})
      : undefined;
  return (
    <View style={styles.box}>
      <Textarea
        value={text}
        onChangeText={onText}
        placeholder="Paste a PGN"
        accessibilityLabel="Game to import"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        numberOfLines={text ? 4 : 1}
        style={styles.field}
      />
      <View style={styles.boxButton}>
        {text ? (
          <HeaderButton
            icon="close"
            iconSize={20}
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => onText('')}
          />
        ) : paste ? (
          <HeaderButton
            icon="clipboard-outline"
            iconSize={20}
            accessibilityRole="button"
            accessibilityLabel="Paste"
            onPress={paste}
          />
        ) : null}
      </View>
    </View>
  );
}

/**
 * A game, a row: the learner's score, their colour, the players, the opening
 * and its length, its pace and its day. It opens the game's review as the
 * side it shows; the king at its end swaps the side.
 */
function GameRow({ game }: { readonly game: ImportedGame }) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const router = useRouter();
  const [side, setSide] = useState<Color>('white');
  const other = opposite(side);
  const { white = 'White', black = 'Black' } = game.players;
  const playable = game.standard;
  const score = scoreOf(game.result, side);
  const detail = [game.opening, playable && `${Math.ceil(game.moves.length / 2)} moves`]
    .filter(Boolean)
    .join(' · ');
  const open = () =>
    router.push(
      reviewHref(game.moves, side, undefined, { players: game.players, from: game.from }),
    );
  const row = (
    <View style={[styles.row, !playable && styles.disabled]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Review ${white} – ${black} as ${colorName(side)}`}
        disabled={!playable}
        onPress={open}
        style={({ pressed, hovered }) => [
          styles.rowLink,
          (pressed || hovered) && { backgroundColor: color.tones.neutral.subtle },
        ]}
      >
        <View
          style={[styles.badge, { backgroundColor: SCORE_TONE[score ?? '½'](color) }]}
          aria-label={score ? SCORE_NAME[score] : 'Unfinished'}
          role="img"
        >
          <Text role="body" style={styles.badgeText}>
            {score ?? '*'}
          </Text>
        </View>
        <View style={styles.middle}>
          <View style={styles.names}>
            <View
              role="img"
              aria-label={`You play ${colorName(side)}`}
              style={[styles.dot, { backgroundColor: DOT[side], borderColor: color.textSecondary }]}
            />
            <Text role="body" numberOfLines={1} style={styles.players}>
              {white} – {black}
            </Text>
          </View>
          {detail ? (
            <Text role="caption" tone="secondary" numberOfLines={1}>
              {detail}
            </Text>
          ) : null}
        </View>
        <View style={styles.end}>
          {game.speed ? (
            <Ionicons
              name={SPEED_ICON[game.speed]}
              size={16}
              color={color.textSecondary}
              aria-label={game.speed}
            />
          ) : null}
          {game.date ? (
            <Text role="caption" tone="secondary">
              {dayLabel(game.date, new Date())}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <HeaderButton
        face={() => <PieceGlyph role="king" color={other} size={24} />}
        accessibilityRole="button"
        accessibilityLabel={`Review as ${colorName(other)}`}
        disabled={!playable}
        onPress={() => setSide(other)}
      />
    </View>
  );
  // A tip says why a row that can't be reviewed is disabled.
  return playable ? row : <Tip tip={NOT_STANDARD}>{row}</Tip>;
}

const NOT_STANDARD = 'The review needs standard chess from the start position.';

type Score = NonNullable<ReturnType<typeof scoreOf>>;
type SemanticColor = ReturnType<typeof useTheme>['theme']['semantic']['color'];

const SCORE_NAME: Record<Score, string> = { '1': 'Won', '½': 'Drew', '0': 'Lost' };
const SCORE_TONE: Record<Score, (color: SemanticColor) => string> = {
  '1': (color) => color.tones.accent.subtle,
  '½': (color) => color.surfaceRaised,
  '0': (color) => color.tones.neutral.subtle,
};
const DOT: Record<Color, string> = {
  white: 'oklch(0.977 0.011 85)',
  black: 'oklch(0.192 0.029 303)',
};

const SPEED_ICON: Record<Speed, ComponentProps<typeof Ionicons>['name']> = {
  bullet: 'rocket-outline',
  blitz: 'flash-outline',
  rapid: 'timer-outline',
  classical: 'hourglass-outline',
  daily: 'sunny-outline',
};

/** The page's width at most: a list, not a board. */
const IMPORT_MAX = 640;

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingVertical: 12 },
  box: { flexDirection: 'row', alignItems: 'flex-start' },
  field: { flex: 1, minHeight: 52, fontFamily: fonts.mono, fontSize: 13 },
  boxButton: { position: 'absolute', right: 6, top: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  disabled: { opacity: 0.45 },
  rowLink: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  badge: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontWeight: '600', fontSize: 15 },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  names: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
  players: { flexShrink: 1, fontWeight: '600' },
  end: { alignItems: 'flex-end', gap: 3 },
});

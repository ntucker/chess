import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Stack, Text, Textarea, useTheme } from '@reactive/silk-native';
import { Link } from 'expo-router';
import { type ComponentProps, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BrowserOnly } from '@/components/BrowserOnly';
import { HeaderButton } from '@/components/HeaderButton';
import { Page } from '@/components/Page';
import { textColumn } from '@/components/PageIntro';
import { PieceGlyph } from '@/components/PieceGlyph';
import { Tip } from '@/components/Tip';
import { type Color, colorName, opposite } from '@/game/replay';
import { type Mood, sideMood } from '@/game/ending';
import { dayLabel, gameFromPgn, type ImportedGame, type Speed } from '@/import/game';
import { positionHref } from '@/review/address';
import { pieceColors } from '@/theme/pieceColors';
import { fonts } from '@/theme/theme';
import { plural } from '@/words';

/**
 * Whether a button can read the clipboard: only a browser lets it (a phone
 * pastes from the box's own menu). Worked out as the module loads, false in the
 * export; only the box drawn in the browser uses it.
 */
const CAN_PASTE =
  process.env.EXPO_OS === 'web' &&
  typeof navigator !== 'undefined' &&
  Boolean(navigator.clipboard?.readText);

/**
 * Import (/import): a box to paste a game into, and the game it reads, a
 * row that opens it on the board. `q` fills the box, as a link to the page can.
 * The export can't know `q`, so the page reads it in the browser.
 */
export function ImportPage({ q }: { readonly q?: string }) {
  return (
    <Page
      title="Import · Opening Night"
      header={{ place: { name: 'Import' }, back: { href: '/', label: 'Back to the board' } }}
      maxWidth={IMPORT_MAX}
    >
      <Stack gap="4" style={styles.content}>
        <BrowserOnly fallback={<ImportBox text="" onText={() => {}} canPaste={false} />}>
          {/* The box reads `initial` once, so a new ?q= takes a new box. */}
          <Importer key={q} initial={q ?? ''} />
        </BrowserOnly>
      </Stack>
    </Page>
  );
}

/** The box and the game it reads (exported for its test). */
export function Importer({ initial }: { readonly initial: string }) {
  const [text, setText] = useState(initial);
  // The side the board takes: it stays as picked from one game to the next.
  const [side, setSide] = useState<Color>('white');
  const game = useMemo(() => gameFromPgn(text), [text]);
  return (
    <>
      <ImportBox text={text} onText={setText} canPaste={CAN_PASTE} />
      {game ? <GameRow game={game} side={side} onSide={setSide} /> : null}
    </>
  );
}

/** The box a game is pasted into, with Paste at its end, or Clear once it holds something. */
function ImportBox({
  text,
  onText,
  canPaste,
}: {
  readonly text: string;
  readonly onText: (text: string) => void;
  /** Paste reads the clipboard: false where the page can't, and in the export, which can't know. */
  readonly canPaste: boolean;
}) {
  const action = text
    ? ({ icon: 'close', label: 'Clear', onPress: () => onText('') } as const)
    : canPaste
      ? ({
          icon: 'clipboard-outline',
          label: 'Paste',
          onPress: () => navigator.clipboard.readText().then(onText, () => {}),
        } as const)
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
      {action ? (
        <View style={styles.boxButton}>
          <HeaderButton
            icon={action.icon}
            iconSize={20}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={action.onPress}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * A game, a row: the learner's score, their colour, the players, the opening
 * and its length, its pace and its day. It opens the game on the board, at its last move, as the
 * side it shows; the king at its end swaps the side.
 */
function GameRow({
  game,
  side,
  onSide,
}: {
  readonly game: ImportedGame;
  readonly side: Color;
  readonly onSide: (side: Color) => void;
}) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const other = opposite(side);
  const { white = 'White', black = 'Black' } = game.players;
  const playable = game.standard;
  const mood = game.result && sideMood(game.result, side);
  const detail = [game.opening, playable && plural(Math.ceil(game.moves.length / 2), 'move')]
    .filter(Boolean)
    .join(' · ');
  const href = positionHref(game.moves, game.moves.length, side, undefined, {
    players: game.players,
    from: game.from,
    result: game.result,
  });
  const rowContent = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open ${white} – ${black} as ${colorName(side)}`}
      disabled={!playable}
      // A static style: Link's asChild drops a style function, so the hover shows on the face inside.
      style={styles.rowTarget}
    >
      {({ pressed, hovered }) => (
        <View
          style={[
            styles.rowFace,
            (pressed || hovered) && { backgroundColor: color.tones.neutral.subtle },
          ]}
        >
          <View
            style={[
              styles.badge,
              { backgroundColor: mood ? BADGES[mood].tone(color) : color.tones.neutral.subtle },
            ]}
            aria-label={mood ? BADGES[mood].name : 'Unfinished'}
            role="img"
          >
            <Text role="body" style={styles.badgeText}>
              {mood ? BADGES[mood].text : '*'}
            </Text>
          </View>
          <View style={styles.middle}>
            <View style={styles.names}>
              <View
                role="img"
                aria-label={`You play ${colorName(side)}`}
                style={[
                  styles.dot,
                  { backgroundColor: pieceColors[side], borderColor: color.textSecondary },
                ]}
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
        </View>
      )}
    </Pressable>
  );
  const row = (
    <View style={[styles.row, !playable && styles.disabled]}>
      {playable ? (
        <Link href={href} asChild>
          {rowContent}
        </Link>
      ) : (
        rowContent
      )}
      <HeaderButton
        face={() => <PieceGlyph role="king" color={other} size={24} />}
        accessibilityRole="button"
        accessibilityLabel={`Open as ${colorName(other)}`}
        disabled={!playable}
        onPress={() => onSide(other)}
      />
    </View>
  );
  // A tip says why a row that can't be opened is disabled.
  return playable ? row : <Tip tip={NOT_STANDARD}>{row}</Tip>;
}

const NOT_STANDARD = 'The board plays standard chess from the start position.';

type SemanticColor = ReturnType<typeof useTheme>['theme']['semantic']['color'];

/** How each ending looks on the row's badge: its text, its name for screen readers, and its tone. */
const BADGES: Record<Mood, { text: string; name: string; tone: (color: SemanticColor) => string }> =
  {
    won: { text: '1', name: 'Won', tone: (color) => color.tones.accent.subtle },
    drawn: { text: '½', name: 'Drew', tone: (color) => color.surfaceRaised },
    lost: { text: '0', name: 'Lost', tone: (color) => color.tones.neutral.subtle },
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

/** The row's corners: its face and its focus ring share them. */
const ROW_RADIUS = 12;

const styles = StyleSheet.create({
  content: { ...textColumn, maxWidth: IMPORT_MAX },
  box: { flexDirection: 'row', alignItems: 'flex-start' },
  // Leaves room for the button at its end, so no text runs under it.
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    paddingRight: 44,
    fontFamily: fonts.mono,
    fontSize: 13,
  },
  boxButton: { position: 'absolute', right: 6, top: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  disabled: { opacity: 0.45 },
  // The row's tap target: its size, and the focus ring's corners.
  rowTarget: { flex: 1, minWidth: 0, borderRadius: ROW_RADIUS },
  // What the row shows, and its hover.
  rowFace: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 12,
    borderRadius: ROW_RADIUS,
  },
  badge: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontWeight: '600', fontSize: 15 },
  middle: { flex: 1, minWidth: 0, gap: 2 },
  names: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1.5 },
  players: { flexShrink: 1, fontWeight: '600' },
  end: { alignItems: 'flex-end', gap: 3 },
});

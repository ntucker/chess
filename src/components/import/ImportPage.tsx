import { useController, useDLE, useSuspense } from '@data-client/react';
import { Button, Pressable, Stack, Text, Textarea, useTheme } from '@reactive/silk-native';
import { Link } from 'expo-router';
import { type ReactNode, use, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BrowserOnly } from '@/components/BrowserOnly';
import { HeaderButton } from '@/components/HeaderButton';
import { usePushUnlessNavigating } from '@/components/navigation';
import { Page } from '@/components/Page';
import { textColumn } from '@/components/PageIntro';
import { PieceGlyph } from '@/components/PieceGlyph';
import { NameInput, SETTLE_MS } from '@/components/sites/NameInput';
import { Reason, SiteAnswer } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import { useSettled } from '@/components/useSettled';
import { type Color, colorName, opposite } from '@/game/replay';
import { type Mood, sideMood } from '@/game/ending';
import { GAME_SITES, type GameSite, sideOf } from '@/game/origin';
import { dayLabel, type ImportedGame, type Speed } from '@/import/game';
import { blankOrUsername, type ImportInput, readInput, USERNAME } from '@/import/input';
import { lessonOf } from '@/lesson/openings';
import { getAccounts, rememberChesscomName, saveChesscomName } from '@/resources/accounts';
import {
  type ChesscomLookup,
  getChesscomGame,
  getLichessGame,
  PLAYER_GAMES,
} from '@/resources/imported';
import { LessonIndexContext } from '@/resources/lesson';
import { reviewHref } from '@/review/address';
import { pieceColors } from '@/theme/pieceColors';
import { fonts } from '@/theme/theme';
import { plural } from '@/words';
import { Icon, type IconName } from '@/components/Icon';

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
 * Import (/import): a box to paste a game, a lichess or chess.com game's link
 * or a player's name into, and the games it names, each a row that opens it
 * on the board. `q` fills the box, as a link to the page can. The export can't
 * know `q`, so the page reads it in the browser.
 */
export function ImportPage({ q }: { readonly q?: string }) {
  return (
    <Page
      title="Import · Opening Night"
      header={{ place: { name: 'Import' }, back: { href: '/', label: 'Back to the board' } }}
      maxWidth={IMPORT_MAX}
    >
      <Stack gap="4" style={styles.content}>
        <BrowserOnly
          fallback={
            <View style={styles.column}>
              <ImportBox text="" onText={() => {}} canPaste={false} />
            </View>
          }
        >
          {/* The box reads `initial` once, so a new ?q= takes a new box. */}
          <Importer key={q} initial={q ?? ''} />
        </BrowserOnly>
      </Stack>
    </Page>
  );
}

/** The box and the games it names (exported for its test). */
export function Importer({ initial }: { readonly initial: string }) {
  const [text, setText] = useState(initial);
  const accounts = useDLE(getAccounts).data;
  // The learner's names, whose side a game they played opens as.
  const signedIn = accounts?.lichess?.username;
  const mine = accounts?.chesscom?.username;
  // Whose archive holds a chess.com link's game: the learner's own, until another is typed.
  const [owner, setOwner] = useState<string>();
  const input = useMemo(() => readInput(text), [text]);
  const ownerName = owner ?? mine ?? '';
  const player = ownerName.trim();
  // A site is asked once the lookup stops changing, so a name typed letter by letter asks once.
  const lookup = lookupOf(input, player);
  // One object for both the ask and the row, so the row reads the answer it asked for.
  const chesscom = useMemo<ChesscomLookup | undefined>(
    () => (input?.kind === 'chesscom' ? { game: input, player } : undefined),
    [input, player],
  );
  const settled = useSettled(lookup, SETTLE_MS) === lookup;
  return (
    <>
      <View style={styles.column}>
        <ImportBox text={text} onText={setText} canPaste={CAN_PASTE} />
        {input?.kind === 'chesscom' ? <OwnerBox name={ownerName} onName={setOwner} /> : null}
        {input?.kind === 'pgn' ? (
          <GameRow game={input.game} side={sideOf(input.game.players, signedIn, mine)} />
        ) : !settled ? null : input?.kind === 'lichess' ? (
          <SiteAnswer key={lookup} site="lichess" ask={getLichessGame} arg={input.id}>
            <LichessGame id={input.id} side={input.side} player={signedIn} />
          </SiteAnswer>
        ) : chesscom && lookup ? (
          <SiteAnswer key={lookup} site="chess.com" ask={getChesscomGame} arg={chesscom}>
            <ChesscomGame lookup={chesscom} mine={mine} />
          </SiteAnswer>
        ) : null}
      </View>
      {settled && input?.kind === 'username' ? (
        <>
          <LookOutButton name={input.name} />
          <PlayerLists key={lookup} name={input.name} />
        </>
      ) : !text.trim() && accounts ? (
        <>
          <LookOutButton />
          <YourGames lichess={signedIn} chesscom={mine} />
        </>
      ) : null}
    </>
  );
}

/**
 * What `input` asks a site, if anything: the same for a name in any case, or
 * a link with another side, so the answer shown stays, and a new one starts
 * afresh, even after a failure. A chess.com link asks nothing until `owner`
 * names a player.
 */
function lookupOf(input: ImportInput | undefined, owner: string) {
  if (input?.kind === 'lichess') return input.id;
  if (input?.kind === 'username') return `@${input.name.toLowerCase()}`;
  if (input?.kind === 'chesscom' && USERNAME.test(owner)) {
    return `${input.type}/${input.id}@${owner.toLowerCase()}`;
  }
  return undefined;
}

/** A lichess game, as the side its link names, else the signed-in player's. */
function LichessGame({
  id,
  side,
  player,
}: {
  readonly id: string;
  readonly side?: Color;
  readonly player?: string;
}) {
  const game = useSuspense(getLichessGame, id);
  return <GameRow game={game} side={side ?? sideOf(game.players, player)} />;
}

/**
 * A chess.com link's game, found in the archive of the player named, as the
 * learner's side (`mine`) if they played it, else that player's. The name that
 * finds it is kept as the learner's when none is yet.
 */
function ChesscomGame({
  lookup,
  mine,
}: {
  readonly lookup: ChesscomLookup;
  readonly mine?: string;
}) {
  const ctrl = useController();
  const game = useSuspense(getChesscomGame, lookup);
  useEffect(() => {
    void ctrl.fetch(rememberChesscomName, lookup.player);
  }, [ctrl, lookup.player]);
  return <GameRow game={game} side={sideOf(game.players, mine, lookup.player)} />;
}

/**
 * The box for whose chess.com game a link names: chess.com finds a game only
 * in a player's archive.
 */
function OwnerBox({
  name,
  onName,
}: {
  readonly name: string;
  readonly onName: (name: string) => void;
}) {
  return (
    <View style={styles.owner}>
      <SiteMark site="chess.com" />
      <NameInput
        value={name}
        onChangeText={onName}
        placeholder="Whose game?"
        accessibilityLabel="Whose chess.com game"
      />
      <Tip tip={OWNER_TIP} focusable>
        <InfoMark size={20} />
      </Tip>
    </View>
  );
}

const OWNER_TIP =
  "chess.com finds a game only in its player's archive: type either player's name. The first that finds a game is kept as yours.";

/**
 * The learner's own games, with nothing in the box: lichess's while signed in
 * (the header signs in), and chess.com's under a box for the learner's name there.
 */
function YourGames({
  lichess,
  chesscom,
}: {
  readonly lichess?: string;
  readonly chesscom?: string;
}) {
  return (
    <View style={styles.lists}>
      {lichess ? <PlayerGames site="lichess" name={lichess} /> : null}
      <PlayerGames site="chess.com" name={chesscom} head={<ChesscomName saved={chesscom} />} />
    </View>
  );
}

/** The way to what the learner's own games show (`LookOutPage`): those of `name`, if they typed theirs. */
function LookOutButton({ name }: { readonly name?: string }) {
  const push = usePushUnlessNavigating();
  return (
    <Tip tip="What your own games show: moves you keep playing that cost you, and openings you score below your level in.">
      <Button
        variant="outline"
        onPress={() => push({ pathname: '/look-out', params: name ? { name } : {} })}
      >
        <Icon name="eye-outline" size={16} /> What to look out for
      </Button>
    </Tip>
  );
}

/**
 * The learner's chess.com name, kept on the device once typing stops or the box
 * is left; blank forgets it. Until typed in, the box shows the saved name, so a
 * name another tab saves shows here too. A name chess.com would refuse stays
 * in the box, marked, and isn't kept.
 */
function ChesscomName({ saved }: { readonly saved?: string }) {
  const ctrl = useController();
  const [draft, setDraft] = useState<string>();
  // Keeps `typed` unless it is the name kept already, then hands the box back to
  // the saved name (unless typing started again), so a name another tab saves
  // later shows and is never written over by a draft kept before it.
  const keep = (typed: string) => {
    if (!blankOrUsername(typed)) return;
    const handBack = () => setDraft((now) => (now === typed ? undefined : now));
    const name = typed.trim();
    if (name === (saved ?? '')) handBack();
    else void ctrl.fetch(saveChesscomName, name).then(handBack);
  };
  const keepSettled = useEffectEvent(keep);
  const settled = useSettled(draft, SETTLE_MS);
  useEffect(() => {
    if (settled !== undefined) keepSettled(settled);
  }, [settled]);
  const leave = () => {
    if (draft !== undefined) keep(draft);
  };
  return (
    <NameInput
      value={draft ?? saved ?? ''}
      onChangeText={setDraft}
      onBlur={leave}
      invalid={draft !== undefined && !blankOrUsername(draft)}
      placeholder="Your chess.com name"
      accessibilityLabel="Your chess.com name"
    />
  );
}

/** A player's games on each site, each list under its site's mark, side by side where they fit. */
function PlayerLists({ name }: { readonly name: string }) {
  return (
    <View style={styles.lists}>
      {GAME_SITES.map((site) => (
        <PlayerGames key={site} site={site} name={name} />
      ))}
    </View>
  );
}

/**
 * A player's games on `site`, under its mark and `head`, by default the
 * player's name. With no name, only the head shows.
 */
function PlayerGames({
  site,
  name,
  head,
}: {
  readonly site: GameSite;
  readonly name?: string;
  readonly head?: ReactNode;
}) {
  return (
    <Stack gap="1" style={styles.list}>
      <View style={styles.listHead}>
        <SiteMark site={site} />
        {head ?? (
          <Text role="body" numberOfLines={1} style={styles.players}>
            {name}
          </Text>
        )}
      </View>
      {name ? (
        <SiteAnswer key={name.toLowerCase()} site={site} ask={PLAYER_GAMES[site]} arg={name}>
          <GameList ask={PLAYER_GAMES[site]} name={name} />
        </SiteAnswer>
      ) : null}
    </Stack>
  );
}

/** A player's games, as `ask` lists them, each as the side they played. */
function GameList({
  ask,
  name,
}: {
  readonly ask: (typeof PLAYER_GAMES)[GameSite];
  readonly name: string;
}) {
  const games = useSuspense(ask, name);
  if (!games.length) return <Reason text="No games yet." />;
  return (
    <Stack gap="1">
      {games.map((game, index) => (
        <GameRow key={game.from ?? index} game={game} side={sideOf(game.players, name)} />
      ))}
    </Stack>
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
        placeholder="Link, PGN or username"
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
 * and its length, its pace and its day. It opens the game's review, at its
 * start, as `side`, in the lesson the game plays into; the king at its
 * end reviews it as the other side.
 */
function GameRow({ game, side }: { readonly game: ImportedGame; readonly side: Color }) {
  const push = usePushUnlessNavigating();
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const other = opposite(side);
  const { white = 'White', black = 'Black' } = game.players;
  const playable = game.standard;
  const mood = game.result && sideMood(game.result, side);
  const detail = [game.opening, playable && plural(Math.ceil(game.moves.length / 2), 'move')]
    .filter(Boolean)
    .join(' · ');
  const index = use(LessonIndexContext);
  const href = (as: Color) => reviewHref(game.moves, as, lessonOf(index, as, game.moves), game);
  const rowContent = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Review ${white} – ${black} as ${colorName(side)}`}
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
                {white}
                <Rating rating={game.ratings.white} /> – {black}
                <Rating rating={game.ratings.black} />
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
              <Icon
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
        <Link href={href(side)} asChild>
          {rowContent}
        </Link>
      ) : (
        rowContent
      )}
      <Tip tip={`Review as ${colorName(other)}`}>
        <HeaderButton
          face={() => <PieceGlyph role="king" color={other} size={24} />}
          accessibilityRole="link"
          accessibilityLabel={`Review as ${colorName(other)}`}
          disabled={!playable}
          onPress={() => push(href(other))}
        />
      </Tip>
    </View>
  );
  // A tip says why a row that can't be opened is disabled.
  return playable ? row : <Tip tip={NOT_STANDARD}>{row}</Tip>;
}

/** A player's rating after their name, in the secondary ink, when the game gives one. */
function Rating({ rating }: { readonly rating?: number }) {
  if (!rating) return null;
  return (
    <Text role="caption" tone="secondary" style={styles.rating}>
      {` ${rating}`}
    </Text>
  );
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

const SPEED_ICON: Record<Speed, IconName> = {
  bullet: 'rocket-outline',
  blitz: 'flash-outline',
  rapid: 'timer-outline',
  classical: 'hourglass-outline',
  daily: 'sunny-outline',
};

/** The page's width at most: room for two sites' lists side by side. */
const IMPORT_MAX = 1120;

/** The box's width at most, and a single game's under it. */
const COLUMN_MAX = 640;

/** How narrow a site's list gets before the lists stack. */
const LIST_MIN = 480;

/** The row's corners: its face and its focus ring share them. */
const ROW_RADIUS = 12;

const styles = StyleSheet.create({
  content: { ...textColumn, maxWidth: IMPORT_MAX },
  column: { width: '100%', maxWidth: COLUMN_MAX, gap: 16 },
  owner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  lists: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 48, rowGap: 24 },
  // No wider than the import box, when one list fills the page.
  list: { flexGrow: 1, flexShrink: 1, flexBasis: LIST_MIN, minWidth: 0, maxWidth: COLUMN_MAX },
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
  rating: { fontFamily: fonts.mono, fontWeight: '400', fontVariant: ['tabular-nums'] },
  end: { alignItems: 'flex-end', gap: 3 },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    // The height of the chess.com name's box, so lists side by side start level.
    minHeight: 44,
    paddingHorizontal: 12,
  },
});

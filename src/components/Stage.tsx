import { Surface, useFlickGesture, useTheme } from '@reactive/silk-native';
import { type ComponentProps, type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { asideAfter, type CardAside } from '@/board/cardAside';
import type { BoardProps } from '@/board/props';
import { gameEnding } from '@/game/ending';
import Board from '@/components/Board';
import { EndingCard } from '@/components/EndingCard';
import { EvaluationBar } from '@/components/EvaluationBar';
import { haptic } from '@/components/haptics';
import type { HeaderProps } from '@/components/Header';
import { Page } from '@/components/Page';
import { PlayerBar } from '@/components/PlayerBar';
import { StillBoard, type StillGame } from '@/components/StillBoard';
import {
  BOARD_COLUMN_GAP,
  BOARD_COLUMN_MAX,
  BOARD_COLUMN_WIDTH,
  BOARD_OFFSET,
  boardColumnLimit,
  boardColumnLimitCss,
  PAGE_SPACE,
  PLAYER_BAR_HEIGHT,
  PLAYER_DISC,
  PROGRAM_FOOT,
  PROGRAM_WIDTH,
  STAGE_GAP,
  TWO_COLUMNS,
  WIDE_PROGRAM_WIDTH_CSS,
  wideProgramWidth,
  WRAPPED_GAP,
} from '@/theme/sideBySide';
import { Transport } from '@/components/Transport';
import { useStepKeys } from '@/components/useStepKeys';
import { replaceGoneWebView } from '@/components/webViewGone';
import type { EvaluationEngine } from '@/evaluation/evaluation';
import { colorName, opposite } from '@/game/replay';
import type { Game } from '@/game/useGame';
import {
  narrowCalc,
  narrowLength,
  narrowStyles,
  PROGRAM_MAX,
  type ScrollingPart,
} from '@/theme/narrow';
import {
  NarrowOnly,
  NarrowScroll,
  useNarrowPageScrolls,
  useNarrowPart,
  useNarrowStyles,
  useNarrowViewport,
} from '@/theme/Narrow';

interface StageProps {
  /** The browser tab's title; none leaves it as it is. */
  readonly title?: string;
  /** What the header shows of where the page is (see `Header`). */
  readonly header?: HeaderProps;
  /** The board column (`BoardColumn`), or a stand-in the same size while it loads. */
  readonly board: ReactNode;
  /** The panel beside the board, or below it on a narrow screen. */
  readonly program: ReactNode;
  /** Small print across the foot of a wide page, under the board and the panel (`Page`). */
  readonly footer?: ReactNode;
  /** On a narrow page, controls fixed under the panel at the screen's foot, such as the review's actions. */
  readonly programFoot?: ReactNode;
  /**
   * Drawn on a wide page above the panel, level with the opponent's name bar, so it stays put
   * whatever the panel holds: the review's Explore. A `fitted` panel draws its own there.
   */
  readonly programHead?: ReactNode;
  /** Whether a phone's panel holds pages (`PhonePages`), which fade their own feet, so it doesn't. */
  readonly paged?: boolean;
  /**
   * A panel that may widen, on a wide page, to two columns (`TWO_COLUMNS`)
   * where the room beside the board holds them, the stage and its header
   * with it (`wideStageMax`). `wide` pre-renders, so a page that loads into
   * a `fitted` one keeps its frame.
   * `fitted` also takes the board column's height, from the board's top to
   * the column's foot (the window's, where the board leaves room under it),
   * and no more, so whatever scrolls scrolls inside it and the board stays
   * in view; it may draw above its top, level with the opponent's name bar
   * (`PROGRAM_ABOVE`). Only a screen that knows its layout is wide
   * (`useLayout`) asks for `fitted`.
   */
  readonly panel?: 'wide' | 'fitted';
}

/**
 * A page with a board: the board column and the panel beside it, under the
 * header. Every screen that shows a board uses it, so they line up the same
 * way. On a narrow page the panel goes below the board and scrolls on its
 * own, so the board stays in view.
 */
export function Stage({
  title,
  header,
  board,
  program,
  footer,
  programFoot,
  programHead,
  paged = false,
  panel,
}: StageProps) {
  const styles = useNarrowStyles(STYLES);
  const part = useNarrowPart();
  const foot = Boolean(programFoot);
  const native = useNativeRoom(foot);
  const fitted = panel === 'fitted';
  const maxWidth = panel ? wideStageMax(foot, native) : STAGE_MAX;
  // Natively the program's width comes from the stage's; the web's reads it (`WIDE_PROGRAM_WIDTH_CSS`).
  const wideProgram = [
    styles.wideProgram,
    native && { width: wideProgramWidth(Math.min(native.page, maxWidth)) },
  ];
  return (
    <Page title={title} header={header} maxWidth={maxWidth} fillsWindow footer={footer}>
      <View {...part('stage', [styles.stage, { maxWidth }, fitted && styles.grow])}>
        <View
          {...part('board-column', [
            styles.boardColumn,
            panel && styles.boardFirst,
            foot ? styles.footLimit : styles.limit,
            native && { maxWidth: native.board },
          ])}
        >
          {board}
          {programHead ? (
            // Placed from the column: the panel's own box clips what's above it natively.
            <View {...part('wide-only', styles.programHead)}>{programHead}</View>
          ) : null}
        </View>
        {fitted ? (
          // Stretched to the column's height; what it holds, laid over it, adds none.
          <View style={[styles.program, wideProgram]}>
            <View style={StyleSheet.absoluteFill}>{program}</View>
          </View>
        ) : (
          <NarrowScroll
            part={PROGRAM_PARTS[`${paged}`][`${foot}`]}
            style={[styles.program, panel && wideProgram]}
          >
            {program}
          </NarrowScroll>
        )}
        {programFoot ? <NarrowOnly style={styles.programFoot}>{programFoot}</NarrowOnly> : null}
      </View>
    </Page>
  );
}

/** The panel's part: by whether it holds pages, then whether controls are fixed under it. */
const PROGRAM_PARTS = {
  false: { false: 'program', true: 'footed-program' },
  true: { false: 'paged-program', true: 'footed-paged-program' },
} as const satisfies Record<`${boolean}`, Record<`${boolean}`, ScrollingPart>>;

/** What the board column shows of a game: its moves, the one on the board, and whose turn it is. */
export type BoardGame = Pick<
  Game,
  'moves' | 'ply' | 'goto' | 'current' | 'toMove' | 'thinking' | 'captures'
>;

interface BoardColumnProps {
  /** The game on the board. */
  readonly game: BoardGame;
  /** The opponent's name bar: who plays the other side and how, and any small control at its end. */
  readonly rival: Pick<
    ComponentProps<typeof PlayerBar>,
    'name' | 'detail' | 'detailWideOnly' | 'detailControl' | 'download' | 'children'
  >;
  /**
   * Who played the game's last move, whom the ending card names when the
   * opponent wins: the rival's name by default. Free play names the
   * opponent that played it, though the learner may have picked another since.
   */
  readonly lastMover?: string;
  /** The player's name bar: its name ("You" without one), and anything to show before the move stepper at its end. */
  readonly player?: Partial<Pick<ComponentProps<typeof PlayerBar>, 'name' | 'children' | 'onRoom'>>;
  /**
   * A finger thrown up from the player's bar: a phone's way to open its
   * settings. Not on a page short enough to scroll, where a finger moving up
   * the bar scrolls the page.
   */
  readonly onFlickUp?: () => void;
  /** The board, with the player's side (`orientation`) at the bottom. */
  readonly board: Omit<BoardProps, 'dom' | 'ending' | 'onEndingPointer' | 'onDrawn'>;
  /** Swaps the sides: given, either name bar's disc is a button that does it. */
  readonly onSwap?: () => void;
  /** The move stepper's middle on a narrow page (`Transport`). */
  readonly stepperMiddle?: ReactNode;
  /** The evaluation bar shows only this engine's analyses in the store (`EvaluationBar`'s `reads`). */
  readonly evaluationReads?: EvaluationEngine;
  /** The moves to the position the evaluation bar reads, when the board shows another than the game's at `ply`. */
  readonly evaluationLine?: readonly string[];
}

/**
 * The board in its frame, with the evaluation bar beside it, the opponent's
 * name bar above it and the player's below, holding the move stepper. The
 * arrow keys step through the moves too. On Android, each move the learner
 * plays ticks (`haptic('moveLanded')`).
 */
export function BoardColumn({
  game,
  rival,
  lastMover,
  player,
  board,
  onSwap,
  stepperMiddle,
  onFlickUp,
  evaluationReads,
  evaluationLine,
}: BoardColumnProps) {
  const { moves, ply, goto } = game;
  const side = board.orientation;
  const other = opposite(side);
  useStepKeys(ply, moves.length, goto);
  const swap = onSwap && { label: `Play as ${colorName(other)}`, onPress: onSwap };
  const styles = useNarrowStyles(STYLES);
  const playerBar = (
    <PlayerBar
      name={player?.name ?? 'You'}
      detail={colorName(side)}
      style={styles.controlsBar}
      color={side}
      toMove={game.toMove === side}
      captures={game.captures}
      swap={swap}
      end={<Transport ply={ply} total={moves.length} onGoto={goto} middle={stepperMiddle} />}
      onRoom={player?.onRoom}
    >
      {player?.children}
    </PlayerBar>
  );
  // Only the game's last position has a result, so stepping back from it puts
  // the ending away; so does a lesson's idea playing back over it on the board.
  const ending = board.fen === game.current.fen ? gameEnding(game.current, side) : undefined;
  // The ending card stays up while the final position is shown, so the
  // learner can put it aside to see the board (`asideAfter`). Leaving that
  // position brings the card back for its next showing.
  const endingFen = ending && board.fen;
  const [aside, setAside] = useState<CardAside>();
  if (aside && aside.at !== endingFen) setAside(undefined);
  // Until the board shows (a pre-rendered page before its script runs,
  // Android's web view while it boots), the frame shows the game still.
  const [drawn, setDrawn] = useState(false);
  const still = drawn ? undefined : { moves: moves.slice(0, ply), orientation: side };
  const [boardKey, setBoardKey] = useState(0);
  return (
    <>
      <PlayerBar
        {...rival}
        style={styles.namesBar}
        color={other}
        toMove={game.toMove === other}
        thinking={game.thinking}
        captures={game.captures}
        swap={swap}
      />
      <View style={styles.boardRow}>
        <EvaluationBar
          line={evaluationLine ?? moves.slice(0, ply)}
          orientation={side}
          reads={evaluationReads}
          style={styles.evaluation}
        />
        <BoardFrame still={still}>
          <Board
            key={boardKey}
            {...board}
            onDrawn={() => setDrawn(true)}
            onMove={(from, to) => {
              haptic('moveLanded');
              board.onMove(from, to);
            }}
            ending={ending}
            onEndingPointer={(pointer) => {
              if (endingFen) setAside((current) => asideAfter(current, pointer, endingFen));
            }}
            dom={{
              style: styles.fill,
              scrollEnabled: false,
              onRenderProcessGone: () =>
                replaceGoneWebView(() => {
                  setBoardKey((key) => key + 1);
                  setDrawn(false);
                }),
            }}
          />
          {ending ? (
            <EndingCard
              ending={ending}
              rival={lastMover ?? rival.name}
              orientation={side}
              aside={aside !== undefined}
            />
          ) : null}
        </BoardFrame>
      </View>
      {onFlickUp ? <FlickUp onFlick={onFlickUp}>{playerBar}</FlickUp> : playerBar}
    </>
  );
}

/**
 * `children`, with a finger thrown up from them calling `onFlick` (silk's
 * `useFlickGesture`), unless the page scrolls.
 */
function FlickUp({
  onFlick,
  children,
}: {
  readonly onFlick: () => void;
  readonly children: ReactNode;
}) {
  const scrolls = useNarrowPageScrolls();
  const flick = useFlickGesture({ direction: 'up', onFlick, enabled: !scrolls });
  return (
    <GestureDetector {...flick}>
      <View>{children}</View>
    </GestureDetector>
  );
}

/**
 * Where the board column stands while what it shows loads: the frame and the
 * space around it, so nothing moves when the board arrives, with `still`'s
 * board in the frame. None leaves the frame empty, as when the page can't be
 * shown.
 */
export function BoardColumnPlaceholder({ still }: { readonly still?: StillGame }) {
  const styles = useNarrowStyles(STYLES);
  return (
    <>
      <View style={styles.namesBar} />
      <View style={styles.boardRow}>
        <View style={styles.evaluation} />
        <BoardFrame still={still} />
      </View>
      <View style={styles.controlsBar} />
    </>
  );
}

/**
 * The board's frame: the box the board column's width limit sizes, down to
 * `--board-min`, which the layout check measures by its id. Chessground draws
 * a little smaller inside it: inside its border, in whole device pixels per square.
 */
function BoardFrame({
  still,
  children,
}: {
  /** The game drawn still under `children`, while they load. */
  readonly still?: StillGame;
  readonly children?: ReactNode;
}) {
  const { theme } = useTheme();
  const styles = useNarrowStyles(STYLES);
  return (
    <Surface
      nativeID="board-frame"
      elevation="overlay"
      radius="md"
      border="subtle"
      style={styles.frame}
    >
      <View
        style={[styles.fill, { borderRadius: theme.semantic.radius.md - 1, overflow: 'hidden' }]}
      >
        {still ? <StillBoard {...still} /> : null}
        {children}
      </View>
    </Surface>
  );
}

/** The evaluation bar's width: a thin strip on a narrow page. */
const EVALUATION_BAR_WIDTH = narrowLength('evaluation-width', 22);
/** Wide enough for the board and the program at their largest: the header's width on a page with no wide panel. */
export const STAGE_MAX = BOARD_COLUMN_MAX + STAGE_GAP + PROGRAM_MAX;
/** The stage, and its header, around a wide program at its widest. */
const WIDE_STAGE_MAX = BOARD_COLUMN_MAX + STAGE_GAP + TWO_COLUMNS.most;
/** The height above a fitted program, level with the opponent's name bar, that it may draw in. */
export const PROGRAM_ABOVE = { height: PLAYER_BAR_HEIGHT.names.wide, gap: BOARD_COLUMN_GAP };

/**
 * Off the web, the board column's width limit, from the window's height, and
 * the page's width inside its padding; on the web, none, as CSS reads both.
 */
function useNativeRoom(foot: boolean) {
  const viewport = useNarrowViewport();
  return (
    viewport && {
      board: boardColumnLimit(viewport.height, viewport.px, foot),
      page: viewport.width - 2 * viewport.px(PAGE_SPACE),
    }
  );
}

/**
 * Around a wide program, the stage, and its header, hold the program's
 * limit: the board column at its limit, the gap, and the program, one
 * column wide unless the room left beside the board holds two
 * (`TWO_COLUMNS`), then two up to their widest. The page centers the stage
 * in what's left. The program has no limit of its own, so each row caps
 * one growing child: given two that both reach their limits, Yoga (React
 * Native's layout) hands the second all the room the first couldn't take,
 * overruns the row and shrinks both below their widths (a 1280×800 tablet
 * drew a 170dp board). One limit lays out as a browser does, so the web
 * takes the same rule.
 */
function wideStageMax(foot: boolean, native: ReturnType<typeof useNativeRoom>) {
  if (native) {
    const room = native.page - native.board - STAGE_GAP;
    const program = room >= TWO_COLUMNS.least ? Math.min(room, TWO_COLUMNS.most) : PROGRAM_MAX;
    return native.board + STAGE_GAP + program;
  }
  // On the web, the room is the page's width (100%) less the board column and the gap. CSS has no
  // condition, so a clamp() steps: its middle term runs from far below 0 to far above its top
  // within a hundredth of a pixel of two columns' least, adding the rest of two columns to one
  // there. Inside that hundredth the panel may be wider than one column, short of two: the lesson
  // shows two only from `TWO_COLUMNS.least` (WideLesson).
  const board = boardColumnLimitCss(foot);
  const room = `100% - ${board} - ${STAGE_GAP}px`;
  const twoColumns = `clamp(0px, (${room} - ${TWO_COLUMNS.least - 0.01}px) * 100000, min(${room}, ${TWO_COLUMNS.most}px) - ${PROGRAM_MAX}px)`;
  return narrowCalc(`${board} + ${STAGE_GAP + PROGRAM_MAX}px + ${twoColumns}`, WIDE_STAGE_MAX);
}
/** How far the column is raised so the program lines up beside it (see below). */
const COLUMN_RAISE = BOARD_OFFSET.minus(WRAPPED_GAP);

// Board and program sit side by side, and a narrow page stacks them, below
// the width they need side by side (SIDE_BY_SIDE_MIN): narrow.css on the web,
// the parts' native styles elsewhere. Just above it, a page scrollbar can take
// some of that width; the two then shrink a little below their widths.
// Side by side, the program should start level with the board, BOARD_OFFSET
// below the column's top; stacked, it should start WRAPPED_GAP below the
// column. The program's top margin is WRAPPED_GAP for the stacked case, and
// the column is raised by the rest of BOARD_OFFSET (a negative margin, offset
// by the stage's padding) so the side-by-side case lines up too.
// The two start from their widths, not a flexBasis (NATIVE_PARTS in narrow.ts says why).
const STYLES = narrowStyles((px) => ({
  fill: { flex: 1 },
  // A fitted stage runs to the window's foot, its panel with it, where the board leaves room under it.
  grow: { flexGrow: 1 },
  stage: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    columnGap: STAGE_GAP,
    paddingTop: px(COLUMN_RAISE),
  },
  boardColumn: {
    flexGrow: 1,
    flexShrink: 1,
    width: BOARD_COLUMN_WIDTH,
    marginTop: px(COLUMN_RAISE.times(-1)),
    gap: BOARD_COLUMN_GAP,
  },
  // Beside a wide program, which starts from its share of the stage (`wideProgramWidth`), the board
  // takes the rest up to its limit before the program grows: the stage holds the program's limit
  // (`wideStageMax`), so shared evenly the program would fill it and leave the board short of its own.
  boardFirst: { flexGrow: 1000, flexShrink: 0 },
  // Its width limit, which keeps room under it for the panel, and for any controls fixed under that.
  limit: { maxWidth: boardColumnLimitCss(false) },
  footLimit: { maxWidth: boardColumnLimitCss(true) },
  namesBar: { height: px(PLAYER_BAR_HEIGHT.names) },
  controlsBar: { height: px(PLAYER_BAR_HEIGHT.controls) },
  // The evaluation bar sits in the column of the players' discs, between
  // them, and the board lines up with the names beside the discs.
  boardRow: { flexDirection: 'row', gap: px(PLAYER_DISC.gap) },
  // Narrower than the discs, and centered under them.
  evaluation: {
    width: px(EVALUATION_BAR_WIDTH),
    marginHorizontal: px(PLAYER_DISC.size.minus(EVALUATION_BAR_WIDTH).times(0.5)),
  },
  frame: { flex: 1, aspectRatio: 1 },
  program: {
    flexGrow: 1,
    flexShrink: 1,
    width: PROGRAM_WIDTH,
    maxWidth: PROGRAM_MAX,
    marginTop: px(WRAPPED_GAP),
  },
  // Its share of the stage, at most a column wide, so its rows read (`wideProgramWidth`); its limit is
  // the stage's (`wideStageMax`).
  wideProgram: { width: WIDE_PROGRAM_WIDTH_CSS, maxWidth: '100%' },
  // Past the column's end, over the panel's start. Its width is the panel's least: the column leaves
  // it no room of its own, so without one its text would wrap at every word.
  programHead: {
    position: 'absolute',
    top: 0,
    left: '100%',
    marginLeft: STAGE_GAP,
    width: PROGRAM_WIDTH,
    alignItems: 'flex-start',
    height: px(PLAYER_BAR_HEIGHT.names),
    justifyContent: 'center',
  },
  // The gap above is the foot's own: PROGRAM_FOOT is the two together.
  programFoot: { width: '100%', height: px(PROGRAM_FOOT), paddingTop: px(WRAPPED_GAP) },
}));

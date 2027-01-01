import { Popover, Pressable, Stack, Text, useTheme } from '@reactive/silk-native';
import { type ComponentRef, useEffect, useId, useRef, useState } from 'react';
import {
  type KeyDownEvent,
  type PointerEvent as ViewPointerEvent,
  StyleSheet,
  View,
} from 'react-native';

import { useCloseBehind } from '@/context/inFront';
import { hoversControl } from '@/pointing';
import { reload } from '@/files/reload';
import { describeOpponent, opponentEngine } from '@/opponent/opponent';
import { useKnownOpponent, useOpponent, useTrainedRating } from '@/opponent/useOpponent';
import { hasAllWanted, loadedShare } from '@/profile/person';
import { type DownloadFailure, useFullStockfishDownload } from '@/resources/download';
import { usePerson } from '@/resources/profiles';
import { useSettings } from '@/settings/SettingsProvider';
import { OUTDATED_NEEDS } from '@/stockfish/fullFiles';
import { FadingScroll, usePopoverSlides } from '@/theme/Narrow';

import { CHOSEN_RADIO, focusIn } from './focusIn';
import { haptic } from './haptics';
import { InSlidingPanel } from './InnerScroll';
import { ProfileChoice } from './opponent/ProfileChoice';
import type { DiscDownload } from './PlayerBar';
import { OpponentStrength, SLIDER_FOOT } from './StrengthSlider';
import { TIPPED_TEXT } from './Tip';
import { Icon } from '@/components/Icon';

const WEB = process.env.EXPO_OS === 'web';

/**
 * How long the popover stays once the pointer leaves it and its trigger, so
 * the pointer can cross the gap between them.
 */
const HOVER_GRACE_MS = 200;

/**
 * What keeps the popover open: the pointer on it or its trigger, or a press of
 * the trigger (or a key), which holds until another, as typing a name in it does.
 */
type Opened = 'hover' | 'pressed';

/** The slider's thumb, which the arrows that open the popover go on to move. */
const THUMB = '[role="slider"]';

/**
 * The opponent's step on the difficulty ladder ("1500", "Stockfish") as a
 * control in running text, opening who the opponent plays as (`ProfileChoice`)
 * and a rating slider with a stop for each step, or the person's rating where
 * a network trained on them plays (`OpponentStrength`). The trigger shows that
 * rating only after words that end in "rated" (`rated`), else the step that plays.
 * With a mouse the slider opens as the pointer comes onto the trigger and
 * closes once it has left both; a press or tap keeps it open until a press
 * lands elsewhere. Choosing a stop leaves it open, to try the next one. From
 * the keyboard, Enter, Space or the up and down arrows open it with the thumb
 * focused, the arrows, Home and End choose, and Escape closes it.
 *
 * On a narrow page it slides up into its place under the trigger, and drags
 * down to close, as a `Sheet` does at the screen's foot.
 */
export function OpponentPicker({ rated = false }: { readonly rated?: boolean }) {
  const opponent = useOpponent();
  const trainedRating = useTrainedRating();
  const { color } = useTheme().theme.semantic;
  const [opened, setOpened] = useState<Opened>();
  const slides = usePopoverSlides();
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const content = useRef<ComponentRef<typeof View>>(null);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Which of the two the pointer is over: entering one leaves the other, even one that unmounted under it.
  const over = useRef<'trigger' | 'popover'>(undefined);
  // Set while a press that began in the popover is held: aborting it stops listening for its lift.
  const pressing = useRef<AbortController>(undefined);
  const popoverId = useId();
  // What a press focuses: the slider, or who plays, where a trained network leaves none or may yet.
  const isKnown = useKnownOpponent() !== undefined;
  const focusTarget = isKnown && trainedRating === undefined ? THUMB : CHOSEN_RADIO;
  useEffect(
    () => () => {
      clearTimeout(closing.current);
      pressing.current?.abort();
    },
    [],
  );

  const open = (how: Opened) => {
    clearTimeout(closing.current);
    // Pointing never undoes a press.
    setOpened((was) => (how === 'hover' ? (was ?? how) : how));
  };
  /** Opens it by a press (or key), which moves focus onto the slider; pointing leaves it on the trigger. */
  const press = () => {
    if (slides) haptic('sheetOpened');
    open('pressed');
    // One the pointer has already opened; any other focuses it as it opens.
    focusIn(content.current, focusTarget);
  };
  const close = () => {
    clearTimeout(closing.current);
    if (over.current === 'popover') over.current = undefined;
    setOpened(undefined);
  };
  useCloseBehind(opened !== undefined, close);
  // The two report in either order as the pointer crosses from one to the other.
  const hover = (part: 'trigger' | 'popover', on: boolean) => {
    if (on) {
      over.current = part;
      open('hover');
      return;
    }
    if (over.current === part) over.current = undefined;
    leave();
  };
  /** Closes a popover opened by pointing, a moment after the pointer is off it and its trigger. */
  const leave = () => {
    // A press (a slide) that strays off the popover keeps it until the pointer lifts.
    if (pressing.current || over.current) return;
    clearTimeout(closing.current);
    closing.current = setTimeout(
      () => setOpened((was) => (was === 'hover' ? undefined : was)),
      HOVER_GRACE_MS,
    );
  };
  // A finger's pointer leaves as it lifts, so only a hovering pointer counts on the popover.
  const hoverPopover = ({ nativeEvent }: ViewPointerEvent, on: boolean) => {
    // Closed, it may still be sliding out, past a resting pointer: that doesn't open it again.
    if (on && !opened) return;
    if (hoversControl(nativeEvent.pointerType)) hover('popover', on);
  };
  // The pointer may lift anywhere on the page, so the page listens for it.
  const holdWhilePressed = () => {
    if (!WEB) return;
    pressing.current?.abort();
    const held = new AbortController();
    pressing.current = held;
    const onLift = () => {
      held.abort();
      if (pressing.current === held) pressing.current = undefined;
      leave();
    };
    window.addEventListener('pointerup', onLift, { signal: held.signal });
    window.addEventListener('pointercancel', onLift, { signal: held.signal });
  };
  const onTriggerKey = (event: KeyDownEvent) => {
    const { key } = event.nativeEvent;
    if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
    event.preventDefault();
    press();
  };

  const described = describeOpponent(opponent);
  const shownRating = rated ? trainedRating : undefined;
  const level = shownRating === undefined ? described.level : String(shownRating);
  const spoken = shownRating === undefined ? `${described.lead} ${level}` : `Rated ${level}`;
  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={`${spoken}, opponent strength`}
        aria-expanded={opened !== undefined}
        {...(WEB ? { 'aria-haspopup': 'dialog', 'aria-controls': opened && popoverId } : {})}
        onKeyDown={onTriggerKey}
        hitSlop={8}
        onHoverIn={() => hover('trigger', true)}
        onHoverOut={() => hover('trigger', false)}
        onPress={() => (opened === 'pressed' ? close() : press())}
        style={styles.trigger}
      >
        {({ hovered }) => {
          const lit = hovered || opened !== undefined;
          const ink = lit ? color.tones.accent.text : color.textPrimary;
          return (
            <>
              <Text
                role="caption"
                numberOfLines={1}
                style={[styles.level, { color: ink, textDecorationColor: ink }]}
              >
                {level}
              </Text>
              <Icon
                name="chevron-down"
                size={11}
                color={ink}
                style={opened ? styles.chevronOpen : undefined}
              />
            </>
          );
        }}
      </Pressable>
      {opponentEngine(opponent).engine === 'stockfish-full' ? <FullStockfishFailure /> : null}
      <Popover.Root
        open={opened !== undefined}
        onOpenChange={(isOpen) => {
          if (!isOpen) close();
        }}
        anchor={trigger}
      >
        <Popover.Content
          nativeID={popoverId}
          role="dialog"
          aria-label="Opponent"
          side="bottom"
          align="start"
          sideOffset={6}
          slides={slides}
          ref={content}
          // Silk's Popover focuses its first control as it opens. Opened by pointing, it takes no focus.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (opened === 'pressed') focusIn(content.current, focusTarget);
          }}
          onPointerEnter={(event) => hoverPopover(event, true)}
          onPointerLeave={(event) => hoverPopover(event, false)}
          onPointerDown={holdWhilePressed}
          style={styles.popover}
        >
          {/* A short window, or a phone, may not have room for all of it. */}
          <FadingScroll
            as={Popover.ScrollView}
            contentStyle={[styles.content, slides && styles.underHandle]}
          >
            <InSlidingPanel value={slides}>
              <Stack gap="5">
                <ProfileChoice onHold={() => open('pressed')} />
                <OpponentStrength byEdge={slides} />
              </Stack>
            </InSlidingPanel>
          </FadingScroll>
        </Popover.Content>
      </Popover.Root>
    </>
  );
}

/**
 * What the opponent still downloads, for its disc to show (`PlayerBar`): full
 * Stockfish, or a person's games, up to as many as are wanted. A failed
 * download of Stockfish is told beside the opponent's name instead. That
 * download stays in the store after another opponent is picked, so the
 * setting decides.
 */
export function useOpponentDownload(): DiscDownload | undefined {
  const { profile: chosen } = useSettings();
  const opponent = useOpponent();
  const profile = usePerson(chosen);
  const download = useFullStockfishDownload();
  if (opponentEngine(opponent).engine === 'stockfish-full' && download && !download.failure) {
    return { label: 'Full Stockfish', percent: download.percent };
  }
  if (!profile || hasAllWanted(profile.accounts)) return undefined;
  return {
    label: `${profile.name}'s games`,
    percent: Math.floor(100 * loadedShare(profile.accounts)),
  };
}

/** What a failed download says, kept short to fit beside the name on a phone. */
const FAILURES: Record<DownloadFailure, string> = {
  retrying: '· retrying download',
  newVersion: OUTDATED_NEEDS ? `· needs ${OUTDATED_NEEDS}` : '· site updated',
};

/**
 * That full Stockfish's download failed, beside its name: it is tried again,
 * or the site has moved to a newer build, with a reload where that helps.
 * While it runs, the opponent's disc shows how far it has got (`useOpponentDownload`).
 */
function FullStockfishFailure() {
  const failure = useFullStockfishDownload()?.failure;
  if (!failure) return null;
  return (
    <>
      <Text role="caption" tone="secondary" numberOfLines={1} style={styles.failure}>
        {FAILURES[failure]}
      </Text>
      {/* Beside the message rather than in it, so a narrow bar cuts the message, not the reload. */}
      {!OUTDATED_NEEDS && failure === 'newVersion' ? (
        <Pressable accessibilityRole="button" onPress={reload} style={styles.reload}>
          <Text role="caption" tone="accent" style={styles.underlined}>
            Reload
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
    borderRadius: 4,
    paddingHorizontal: 2,
    marginHorizontal: 1,
  },
  level: TIPPED_TEXT,
  chevronOpen: { transform: [{ rotate: '180deg' }] },
  // Gives way before the strength and its chevron beside it.
  failure: { flexShrink: 1, minWidth: 0 },
  reload: { flexShrink: 0 },
  underlined: { textDecorationLine: 'underline' },
  // As wide as a 360 px phone allows (Silk keeps 8 px from each edge).
  popover: { width: 344, padding: 0 },
  // The foot's is in place of the pane's room for its fade (`FadingScroll`); the slider's tooltip opens past it.
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: SLIDER_FOOT },
  // Sliding, it has a handle above, which Silk leaves room for.
  underHandle: { paddingTop: 8 },
});

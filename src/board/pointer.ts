// What the pointer does on the board that chessground doesn't report: the
// square picked before a press, where a piece being dragged is over, and a
// mouse coming onto the board or a finger tapping it. Moves still belong to
// chessground.

import { hovers } from '@/pointing';

/** Where pointer events come from: the board's element, or the page it is on. */
type PointerSource = Pick<GlobalEventHandlers, 'addEventListener' | 'removeEventListener'>;

/** What `watchPick` knows, and how to stop it. */
interface PickWatch<S extends string> {
  /** The square picked as the last press noted started, if one was. */
  readonly beforePress: () => S | undefined;
  readonly stop: () => void;
}

/**
 * Notes the square `picked` before each press on `board`, leaving out a second
 * finger's. Chessground reports a press a moment after it has acted on it,
 * when a move has already dropped the pick, so it is read as the press starts:
 * a capture listener on the board's own element runs before chessground's
 * handlers inside it. `onMovePress` hears each press that can play a move,
 * with that square and where the press is.
 */
export function watchPick<S extends string>(
  board: PointerSource,
  picked: () => S | undefined,
  onMovePress: (picked: S | undefined, x: number, y: number) => void,
): PickWatch<S> {
  let before: S | undefined;
  const onDown = ({ isPrimary, buttons, shiftKey, clientX, clientY }: PointerEvent) => {
    // Chessground ignores a second finger, which can land before it has
    // reported the first one's press and would replace that press's pick.
    if (!isPrimary) return;
    before = picked();
    // Chessground plays a move only for a finger or the left button alone,
    // without shift, which draws an arrow instead.
    if (buttons === 1 && !shiftKey) onMovePress(before, clientX, clientY);
  };
  board.addEventListener('pointerdown', onDown, { capture: true });
  return {
    beforePress: () => before,
    stop: () => board.removeEventListener('pointerdown', onDown, { capture: true }),
  };
}

/** A piece being dragged from `from`, over `to`: absent over its own square or off the board. */
export interface Drag<S extends string> {
  readonly from: S;
  readonly to?: S;
}

/**
 * Reports each square a dragged piece is over, as `{ from, to }`, and null
 * once the drag ends. `dragged` is the square of the piece being dragged, if
 * one is; `squareAt` finds a square by screen position. A drop that `plays`
 * a move reports nothing, since the move's new position takes over from the
 * drag. Returns a function that stops. Example: dragging the c7 pawn over
 * c6, then off the board, then dropping it on c5 reports c7-c6, c7, then
 * nothing more if c7-c5 is a move, or null if it isn't.
 */
export function watchDrag<S extends string>(
  page: PointerSource,
  dragged: () => S | undefined,
  squareAt: (x: number, y: number) => S | undefined,
  plays: (from: S, to: S) => boolean,
  report: (drag: Drag<S> | null) => void,
): () => void {
  let over: Drag<S> | null = null;
  const show = (next: Drag<S> | null) => {
    if (next?.from === over?.from && next?.to === over?.to) return;
    over = next;
    report(next);
  };
  // The square a piece from `from` is over: none over its own square.
  const target = (from: S, { clientX, clientY }: PointerEvent) => {
    const to = squareAt(clientX, clientY);
    return to === from ? undefined : to;
  };
  const onMove = (event: PointerEvent) => {
    // Chessground drags with one finger; a second one moves nothing.
    if (!event.isPrimary) return;
    const from = dragged();
    show(from ? { from, to: target(from, event) } : null);
  };
  // The drop is where the pointer lifts, which a last move may not have reached.
  const onUp = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    const to = over && target(over.from, event);
    if (over && to && plays(over.from, to)) over = null;
    else show(null);
  };
  const onCancel = ({ isPrimary }: PointerEvent) => {
    if (isPrimary) show(null);
  };

  page.addEventListener('pointermove', onMove);
  page.addEventListener('pointerup', onUp);
  page.addEventListener('pointercancel', onCancel);
  return () => {
    page.removeEventListener('pointermove', onMove);
    page.removeEventListener('pointerup', onUp);
    page.removeEventListener('pointercancel', onCancel);
    // A drag in progress ends, so whoever listens isn't left showing it.
    show(null);
  };
}

/**
 * What a pointer did to the board as a whole: a hovering pointer (a mouse)
 * came onto it or left it, or a finger or pen tapped it.
 */
export type BoardPointer = 'enter' | 'leave' | 'tap';

/** How far, in CSS pixels, a press may move and still be a tap. */
const TAP_SLOP = 10;

/**
 * Reports a mouse coming onto `target` and leaving it, and a finger or pen
 * tapping it: pressing it and lifting without ever moving more than
 * `TAP_SLOP`. Reports only while `listening()` is true, and a tap only when it
 * was true at both press and lift: the press that plays the mating move starts
 * before the board listens, so its lift is no tap. A swipe across it, or a
 * press that started elsewhere, is no tap either. Returns a function that stops.
 */
export function watchBoardPointer(
  target: PointerSource,
  listening: () => boolean,
  report: (pointer: BoardPointer) => void,
): () => void {
  let press: { x: number; y: number } | undefined;
  const onEnter = ({ pointerType }: PointerEvent) => {
    if (hovers(pointerType) && listening()) report('enter');
  };
  const onLeave = ({ pointerType }: PointerEvent) => {
    if (hovers(pointerType) && listening()) report('leave');
  };
  const onDown = ({ pointerType, isPrimary, clientX, clientY }: PointerEvent) => {
    const tapping = isPrimary && !hovers(pointerType) && listening();
    press = tapping ? { x: clientX, y: clientY } : undefined;
  };
  // A press that strays further than TAP_SLOP is no tap, even if it comes back.
  const strays = ({ clientX, clientY }: PointerEvent) =>
    !!press && Math.hypot(clientX - press.x, clientY - press.y) > TAP_SLOP;
  const onMove = (event: PointerEvent) => {
    if (event.isPrimary && strays(event)) press = undefined;
  };
  const onUp = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    if (press && !strays(event) && listening()) report('tap');
    press = undefined;
  };
  const onCancel = () => {
    press = undefined;
  };
  target.addEventListener('pointerenter', onEnter);
  target.addEventListener('pointerleave', onLeave);
  target.addEventListener('pointerdown', onDown);
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  return () => {
    target.removeEventListener('pointerenter', onEnter);
    target.removeEventListener('pointerleave', onLeave);
    target.removeEventListener('pointerdown', onDown);
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onCancel);
  };
}

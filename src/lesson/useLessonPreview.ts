/** What the learner points at, and how they point. */
import { useCallback, useMemo } from 'react';

import type { Square } from '@/board/drawing';
import type { Drag } from '@/board/pointer';

import type { Uci } from './lesson';
import type { BoardNote } from './mistakes';
import { samePointer } from './peek';
import type { ScreenStore } from './screen';
import type { Candidate } from './select';
import { useRouteWalk } from './useRouteWalk';
import {
  type LessonView,
  type OpportunityPreview,
  type Pointer,
  preview,
  previewedSetup,
} from './view';

/** What the learner does on the board besides playing a move. */
export interface BoardPointing {
  /** A piece is dragged over a square, or its drag ends (null). */
  readonly drag: (drag: Drag<Square> | null) => void;
  /** A click selects the piece on `selected`, or lets one go. */
  readonly select: (selected: Square | undefined) => void;
  readonly endPreview: () => void;
}

/**
 * What the learner points at on the board at `view`, held in `screen`
 * (`peek.ts`): the preview of a candidate or an opportunity's row, the piece
 * picked up, the idea card's note, the idea playing back, and the handlers
 * that point, in the panel (`pointing`) and on the board (`boardPointing`).
 * `top` and `stepRows` are the rows the list shows besides the guide's. While
 * `pending`, a lesson is loading and nothing previews. With `reducedMotion`
 * the board goes straight to a set-up pointed at rather than walk there.
 */
export function useLessonPreview(
  [{ peek }, dispatch]: ScreenStore,
  {
    view,
    top,
    stepRows,
    pending,
    reducedMotion,
  }: {
    readonly view: LessonView;
    readonly top: readonly Candidate[];
    readonly stepRows: readonly Candidate[];
    readonly pending: boolean;
    readonly reducedMotion: boolean;
  },
) {
  const { key } = view;
  const here = !pending && peek?.key === key ? peek : undefined;
  const playing = here?.kind === 'play' ? here : undefined;
  // A playback plays in its candidate's position, wherever the pointer goes.
  const pointer = playing ? playing.from : here?.candidate;
  const previewOf = useCallback(
    (at: Pointer) => preview(view, at, [...top, ...stepRows]),
    [view, top, stepRows],
  );
  const pointed = useMemo(() => pointer && previewOf(pointer), [pointer, previewOf]);
  const pointedSetup = previewedSetup(pointed);
  // Under an idea playing back nothing walks: the board is the idea's.
  const walkedTo = playing ? undefined : pointedSetup;
  const { walk, shown } = useRouteWalk(key, walkedTo, reducedMotion);
  const previewed = walkedTo ? shown : pointed;
  // Rows report every mouse move, and a dispatch renders the screen even when
  // the reducer keeps its state, so the mouse moving on a row already pointed
  // at sends none. By `peek`, not `here`: the row's preview may be hidden by
  // a playback or a loading lesson.
  const pointedAt = (candidate: Pointer) =>
    peek?.key === key && samePointer(peek.candidate, candidate);
  return {
    previewed,
    /** The set-up of the opportunity list's row pointed at, from when it is, before the board has walked there. */
    pointedSetup,
    /** How far the board has walked to it. */
    walk,
    /** A dragged piece's square, or else that of one a click selected. */
    lifted: pointer?.at === 'drag' ? pointer.from : here?.selected,
    /** The idea card's note pointed at. */
    note: here?.note,
    playing,
    pointing: {
      /**
       * The learner points at a candidate list row. Leaving a row keeps its
       * preview, so the learner can move on to its notes; `leave` ends it.
       * `time` is the mouse's: a press or focus always goes, since it may hold the row.
       */
      pointRow: (uci: Uci, time?: number) => {
        const candidate: Pointer = { at: 'row', uci };
        if (time !== undefined && pointedAt(candidate)) return;
        dispatch({ type: 'candidate', key, candidate, time });
      },
      /**
       * The learner points at an opportunity row, of the list or of an opened
       * guide: the board previews it, and `leave` ends it.
       */
      pointOpportunity: (preview: OpportunityPreview) => {
        const candidate: Pointer = { at: 'opportunity', preview };
        if (!pointedAt(candidate)) dispatch({ type: 'candidate', key, candidate });
      },
      /** The mouse reaches the idea card at `time`: a row it only crossed on the way gives the card back. */
      reachCard: (time: number) => dispatch({ type: 'card', key, time }),
      /** The learner points at a note on the idea card, or at none. */
      pointNote: (note: BoardNote | undefined) => dispatch({ type: 'note', key, note }),
      /** The learner lets a note on the idea card go: the mouse leaves it, or a second tap. */
      leaveNote: (note: BoardNote) => dispatch({ type: 'leaveNote', key, note }),
      /** The learner leaves the candidates and the idea card, or the opportunities: previews end. */
      leave: () => dispatch({ type: 'leave' }),
    },
    boardPointing: {
      /**
       * A piece dragged over a square previews its candidate there. Over a
       * square without one it is only the piece, so dragging on over such
       * squares re-renders nothing.
       */
      drag: (drag) => {
        const at: Pointer | undefined = drag ? { at: 'drag', ...drag } : undefined;
        const candidate = at && !previewOf(at) ? { ...at, to: undefined } : at;
        dispatch({ type: 'candidate', key, candidate });
        // A drag that ends without a move lets the piece go. Chessground does too,
        // except after a drop on another square the piece can't move to, where it
        // keeps the piece selected and this lets it go (a known gap).
        if (!drag) dispatch({ type: 'select', key });
      },
      select: (selected) => {
        // A row pointed at whose board hasn't left the game yet would cover the piece picked.
        if (walk && !shown) dispatch({ type: 'candidate', key });
        dispatch({ type: 'select', key, selected });
      },
      endPreview: () => dispatch({ type: 'candidate', key }),
    } satisfies BoardPointing,
  };
}

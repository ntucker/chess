import { useCallback, useMemo } from 'react';

import type { Lesson, Uci } from './lesson';
import type { BoardNote } from './mistakes';
import { samePointer } from './peek';
import type { ScreenStore } from './screen';
import type { Candidate } from './select';
import { type LessonView, type OpportunityPreview, type Pointer, preview } from './view';

/**
 * What the learner points at on the board at `view`, held in `screen`
 * (`peek.ts`): the preview of a candidate or an opportunity's row, the piece
 * picked up, the idea card's note, the idea playing back, and the handlers
 * that point (`pointing`). `top` and `stepRows` are the rows the list shows
 * besides the guide's. While `pending`, a lesson is loading and nothing previews.
 */
export function useLessonPreview(
  [{ peek }, dispatch]: ScreenStore,
  {
    lesson,
    view,
    top,
    stepRows,
    pending,
  }: {
    readonly lesson: Lesson;
    readonly view: LessonView;
    readonly top: readonly Candidate[];
    readonly stepRows: readonly Candidate[];
    readonly pending: boolean;
  },
) {
  const { key } = view;
  const here = !pending && peek?.key === key ? peek : undefined;
  const playing = here?.kind === 'play' ? here : undefined;
  // A playback plays in its candidate's position, wherever the pointer goes.
  const pointer = playing ? playing.from : here?.candidate;
  const previewOf = useCallback(
    (at: Pointer) => preview(lesson, view, at, [...top, ...stepRows]),
    [lesson, view, top, stepRows],
  );
  const previewed = useMemo(() => pointer && previewOf(pointer), [pointer, previewOf]);
  // Rows report every mouse move, and a dispatch renders the screen even when
  // the reducer keeps its state, so the mouse moving on a row already pointed
  // at sends none. By `peek`, not `here`: the row's preview may be hidden by
  // a playback or a loading lesson.
  const pointedAt = (candidate: Pointer) =>
    peek?.key === key && samePointer(peek.candidate, candidate);
  return {
    previewed,
    /** The preview pointing at `at` would show. */
    previewOf,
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
  };
}

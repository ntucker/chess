import { useEffect, useEffectEvent, useRef } from 'react';
import type { PointerEvent } from 'react-native';

import { hovers, keyboardFocused } from '@/board/pointer';

/**
 * A row's handlers for previewing it on the board, spread on its Pressable:
 * a mouse moving on it, keyboard focus or a finger holding it previews it
 * (`onPreview`), and the finger lifting ends a hold's preview
 * (`onPreviewEnd`), playing nothing, since a press held long isn't a press.
 * A move, not an enter: a row that comes under a still mouse previews
 * nothing until the mouse moves. `pointed`: whether the board previews the
 * row already, as under a resting mouse, which keeps it after a long press.
 * A pointed row's preview ends when the row unmounts, or the board would
 * keep showing a row no longer listed.
 */
export function usePreviewPress(onPreview: () => void, onPreviewEnd: () => void, pointed: boolean) {
  // A hold's preview lasts until its finger lifts.
  const held = useRef(false);
  const gone = useEffectEvent(() => {
    if (pointed) onPreviewEnd();
  });
  useEffect(() => () => gone(), []);
  return {
    onLongPress: () => {
      if (pointed) return;
      held.current = true;
      onPreview();
    },
    onPressOut: () => {
      if (held.current) onPreviewEnd();
      held.current = false;
    },
    onPointerMove: ({ nativeEvent }: PointerEvent) => {
      if (hovers(nativeEvent.pointerType)) onPreview();
    },
    onFocus: (event: unknown) => {
      if (keyboardFocused(event)) onPreview();
    },
  };
}

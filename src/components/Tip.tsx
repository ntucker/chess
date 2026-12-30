import { Text, Tooltip, useTheme } from '@reactive/silk-native';
import { type ComponentRef, createContext, type ReactNode, type RefObject, use } from 'react';
import type { StyleProp, TextStyle, View, ViewStyle } from 'react-native';

import { Notation } from '@/components/Notation';
import { spokenOnly } from '@/theme/narrow';
import { Icon, type IconName } from '@/components/Icon';

interface Props {
  /** What `children` mean, in a line: "Blunder: gave away 20% or more of your winning chances." */
  readonly tip: string;
  readonly children: ReactNode;
  /** The trigger's box, around `children`. */
  readonly style?: StyleProp<ViewStyle>;
  /**
   * Keyboard focus can land on the tip itself, for `children` that take
   * none, such as a disabled button: focus opens it as on a control.
   */
  readonly focusable?: boolean;
  /** Whether it shows, for a caller that opens it another way too; left out, it keeps its own state. */
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
}

/**
 * The view that the tips inside it open under, where one beside its own row
 * would cover the row above, and take its press: a menu.
 */
export const TipsUnder = createContext<RefObject<ComponentRef<typeof View> | null> | undefined>(
  undefined,
);

/**
 * `children` with `tip` beside them while asked for: a mouse resting on
 * them, keyboard focus landing inside them, or a tap. Screen readers read
 * the tip after `children`, so the words reach everyone without taking room
 * on the screen; inside a control with its own label (a list row), which
 * screen readers read in place of its content, the control says the tip as
 * its hint (`useSpokenHint`).
 *
 * ```tsx
 * <Tip tip="Blunder: gave away 20% or more of your winning chances.">
 *   <QualityBadge quality="blunder" size={20} />
 * </Tip>
 * ```
 */
export function Tip({ tip, children, style, focusable, open, onOpenChange }: Props) {
  const under = use(TipsUnder);
  return (
    <Tooltip.Root open={open} onOpenChange={onOpenChange} anchor={under}>
      <Tooltip.Trigger style={style} focusable={focusable}>
        {children}
        <Text style={spokenOnly}>{tip}</Text>
      </Tooltip.Trigger>
      {/* As Silk sets a string, with any move it names in the learner's notation. */}
      <Tooltip.Content {...(under && { side: 'bottom', align: 'start' })}>
        <Text role="label">
          <Notation>{tip}</Notation>
        </Text>
      </Tooltip.Content>
    </Tooltip.Root>
  );
}

/** `children`, with `tip` in a tooltip where there is one (`Tip`). */
export function MaybeTip({
  tip,
  children,
  ...trigger
}: Pick<Props, 'children' | 'style' | 'focusable'> & { readonly tip: string | undefined }) {
  return tip ? (
    <Tip tip={tip} {...trigger}>
      {children}
    </Tip>
  ) : (
    children
  );
}

/**
 * Words that open a tip, marked as a term with more behind it: dotted
 * underneath (solid on Android, which draws no dotted line). Put the words
 * in a span (React Native's `Text`) inside the styled text: Android drops a
 * paragraph's underline when the paragraph moves if text sits straight in
 * it (facebook/react-native#58579), and list rows move.
 */
export const TIPPED_TEXT = {
  textDecorationLine: 'underline',
  textDecorationStyle: 'dotted',
} as const satisfies TextStyle;

/**
 * The mark that something has a tip to show, `size` to suit the text beside
 * it: an info mark, or `name`, an icon that names what the tip explains.
 */
export function InfoMark({
  size,
  name = 'information-circle-outline',
  style,
}: {
  readonly size: number;
  readonly name?: IconName;
  readonly style?: StyleProp<TextStyle>;
}) {
  const { theme } = useTheme();
  return <Icon name={name} size={size} color={theme.semantic.color.textSecondary} style={style} />;
}

/**
 * A heading, `children`, with `tip` and an info mark beside it that hints
 * the tip is there: "Opportunities ⓘ".
 */
export function HeadingTip({
  tip,
  children,
  style,
}: {
  readonly tip: string;
  readonly children: ReactNode;
  readonly style?: StyleProp<ViewStyle>;
}) {
  return (
    <Tip tip={tip} style={[HEADING_ROW, style]}>
      {children}
      <InfoMark size={HEADING_INFO_SIZE} />
    </Tip>
  );
}

/** The mark beside the heading's last word, as wide as it needs. */
const HEADING_ROW: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 4,
  flexShrink: 1,
};
/** The info mark, about as tall as an eyebrow's capitals. */
export const HEADING_INFO_SIZE = 13;

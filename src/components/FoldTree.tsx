import Ionicons from '@expo/vector-icons/Ionicons';
import { a11yState, Pressable, useTheme } from '@reactive/silk-native';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * How a tree folds and draws its rows (`FoldBranch`): the opening list's
 * variations and an opened opportunity's lines, each folded but for the line
 * the board is in.
 */
export interface Folding<N> {
  readonly children: (node: N) => readonly N[];
  /** Tells a node from its siblings, as a React key. */
  readonly key: (node: N) => string;
  /**
   * Whether the branch under `node` shows, until the learner toggles it: read
   * at each render, so a tree can follow the board, opening the line it is in.
   */
  readonly startsOpen: (node: N) => boolean;
  /** What the chevron before `node` does, for screen readers: "Variations of …". */
  readonly toggleLabel: (node: N) => string;
  /** The height of the first line of a row at `depth`, so its chevron sits level with it however the row wraps. */
  readonly lineHeight: (depth: number) => number;
  /** `node`'s own row at `depth` (0 for the tree's top). */
  readonly row: (node: N, depth: number) => ReactNode;
}

/**
 * `node`'s row at `depth`, then, while it is open, the branches under it,
 * hung from its chevron (›) on a thin rule. `gutter` keeps the chevron's
 * space before a row without one, when a row beside it has one, so the rows
 * in a column line up. `footer` follows the branches under it, and shows and
 * hides with them.
 */
export function FoldBranch<N>({
  node,
  depth,
  gutter,
  footer,
  folding,
}: {
  readonly node: N;
  readonly depth: number;
  readonly gutter: boolean;
  readonly footer?: ReactNode;
  readonly folding: Folding<N>;
}) {
  const { theme } = useTheme();
  const [toggled, setToggled] = useState<boolean>();
  const children = folding.children(node);
  // Whether the branches under it show; none for a node without any.
  const open = children.length ? (toggled ?? folding.startsOpen(node)) : undefined;
  // The branches under it mount the first time they show, so a big tree's
  // folded rows cost nothing until opened (a guide can hold thousands).
  const [shown, setShown] = useState(false);
  if (open && !shown) setShown(true);
  // Below the top, the rows under it hang on a rule from this row's chevron.
  const underRule = depth > 0;
  // The rows under it keep a chevron's space when one of them has a chevron,
  // so their column lines up; and always under a rule, so they start right of
  // this row's text, not left of it.
  const childGutter = underRule || children.some((child) => folding.children(child).length > 0);
  return (
    <>
      <View style={styles.branch}>
        {open === undefined ? (
          gutter && <View style={styles.toggle} />
        ) : (
          <FoldToggle
            label={folding.toggleLabel(node)}
            height={folding.lineHeight(depth)}
            open={open}
            onPress={() => setToggled(!open)}
          />
        )}
        {folding.row(node, depth)}
      </View>
      {open === undefined ? (
        footer
      ) : (
        // A closed branch that has shown stays mounted, only hidden: the
        // branches under it keep the learner's toggles, and a row that scrolls
        // itself into view does so once, not each time its branch reopens.
        <View
          style={[
            styles.rows,
            underRule && {
              ...styles.subRows,
              borderLeftColor: theme.semantic.color.borderSubtle,
            },
            !open && styles.closed,
          ]}
        >
          {shown &&
            children.map((child) => (
              <FoldBranch
                key={folding.key(child)}
                node={child}
                depth={depth + 1}
                gutter={childGutter}
                folding={folding}
              />
            ))}
          {footer}
        </View>
      )}
    </>
  );
}

/** The chevron before a row that shows or hides the branches under it. */
function FoldToggle({
  label,
  height,
  open,
  onPress,
}: {
  readonly label: string;
  readonly height: number;
  readonly open: boolean;
  readonly onPress: () => void;
}) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...a11yState({ expanded: open })}
      // At least 44 points to a finger's press, past the chevron's 28 and its row's height.
      hitSlop={HIT_SLOP}
      onPress={onPress}
      style={[styles.toggle, { height }]}
    >
      {({ hovered, pressed }) => (
        <View
          style={[
            styles.toggleFace,
            (hovered || pressed) && { backgroundColor: color.tones.neutral.subtle },
          ]}
        >
          <FoldChevron open={open} active={hovered || pressed} />
        </View>
      )}
    </Pressable>
  );
}

/**
 * The chevron that says whether what it toggles shows: down when open, and
 * in the primary ink while `active` (pointed at or pressed).
 */
export function FoldChevron({
  open,
  active,
}: {
  readonly open: boolean;
  readonly active: boolean;
}) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  return (
    <Ionicons
      name="chevron-forward"
      size={CHEVRON}
      color={active ? color.textPrimary : color.textSecondary}
      style={open && styles.chevronOpen}
    />
  );
}

const CHEVRON = 14;
const HIT_SLOP = { top: 4, bottom: 4, left: 8, right: 8 };
/** The chevron's column. */
export const FOLD_TOGGLE = 28;

const styles = StyleSheet.create({
  rows: { gap: 2 },
  closed: { display: 'none' },
  // Branches hang from their parent's chevron on a thin rule.
  subRows: { marginLeft: FOLD_TOGGLE / 2, paddingLeft: 6, borderLeftWidth: 1 },
  branch: { flexDirection: 'row', alignItems: 'flex-start' },
  // Rounded for its focus ring.
  toggle: { width: FOLD_TOGGLE, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  toggleFace: {
    width: FOLD_TOGGLE,
    height: FOLD_TOGGLE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
});

import { Badge, Pressable, Text, useTheme } from '@reactive/silk-native';
import { Link, useRouter } from 'expo-router';
import { type ComponentRef, type ReactNode, use, useEffect, useMemo, useRef } from 'react';
import { Text as RNText, StyleSheet, View } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { FoldBranch, type Folding } from '@/components/FoldTree';
import { plainPress } from '@/components/FootnoteLink';
import { goBack } from '@/components/navigation';
import { Notation } from '@/components/Notation';
import { Page } from '@/components/Page';
import { PageIntro, textColumn } from '@/components/PageIntro';
import { SourceCredits } from '@/components/lesson/SourceCredits';
import { STAGE_MAX } from '@/components/Stage';
import { type Color, COLORS, colorName } from '@/game/replay';
import type { VariationId } from '@/lesson/lesson';
import { variationHref } from '@/lesson/openings';
import {
  listedPath,
  type ListedOpening,
  type ListedVariation,
  type ListPlace,
  openingList,
} from '@/lesson/openingList';
import { LessonIndexContext, type LessonId } from '@/resources/lesson';
import { narrowLength, narrowStyles } from '@/theme/narrow';
import { useNarrowStyles } from '@/theme/Narrow';
import { fonts, typography } from '@/theme/theme';

/**
 * Every opening the app teaches, by the side the learner plays, each with
 * its variations as a tree: a page on top of the board's, as a phone stacks
 * screens. Picking a line goes back to the board's page and starts it at
 * that line. Back, or the line the board was in (`here`), returns to the
 * board as it was left, since the page underneath stays mounted.
 */
export function OpeningList({ here }: { readonly here?: ListPlace<LessonId> }) {
  const index = use(LessonIndexContext);
  const openings = useMemo(() => openingList(index), [index]);
  return (
    <Page
      title="Openings · Opening Night"
      header={{
        place: { name: 'Openings' },
        back: {
          href: here ? variationHref(here.lesson, here.variation) : '/',
          label: 'Back to the board',
        },
      }}
      maxWidth={STAGE_MAX}
    >
      <View style={styles.content}>
        <PageIntro eyebrow="The program" title="Every opening">
          Pick a line to play it from its first move. Going back keeps the game you left.
        </PageIntro>
        {COLORS.map((side) => (
          <SideSection key={side} side={side} openings={openings[side]} here={here} />
        ))}
      </View>
    </Page>
  );
}

function SideSection({
  side,
  openings,
  here,
}: {
  readonly side: Color;
  readonly openings: readonly ListedOpening<LessonId>[];
  readonly here?: ListPlace<LessonId>;
}) {
  const { theme } = useTheme();
  const spacing = useNarrowStyles(STYLES);
  if (!openings.length) return null;
  return (
    <View style={styles.side}>
      <View style={[styles.sideHead, { borderBottomColor: theme.semantic.color.borderSubtle }]}>
        <Eyebrow>Playing {colorName(side)}</Eyebrow>
      </View>
      <View style={spacing.openings}>
        {openings.map((opening, index) => (
          <OpeningEntry
            lastOfSide={index === openings.length - 1}
            key={opening.id}
            opening={opening}
            here={here?.lesson === opening.id ? (here.variation ?? opening.root.id) : undefined}
          />
        ))}
      </View>
    </View>
  );
}

/**
 * One opening: its name, then its variations as a tree, each branch closed
 * but those on the way to `here`, the variation the board was in. Its
 * sources' credits show under its variations, while they show.
 */
function OpeningEntry({
  opening,
  here,
  lastOfSide,
}: {
  readonly opening: ListedOpening<LessonId>;
  readonly here?: VariationId;
  readonly lastOfSide: boolean;
}) {
  const { root } = opening;
  const spacing = useNarrowStyles(STYLES);
  const path = listedPath(root, here);
  // Each branch starts closed but those on the way to `here`.
  const folding: Folding<ListedVariation> = {
    children: (variation) => variation.children,
    key: (variation) => variation.id,
    startsOpen: (variation) => path.includes(variation.id),
    toggleLabel: (variation) => `Variations of ${variation.name}`,
    lineHeight: (depth) => {
      const role = typography[nameRole(depth)];
      return 2 * ROW_PAD + role.size * role.lineHeight;
    },
    row: (variation, depth) => (
      <LineLink
        lesson={opening.id}
        variation={variation}
        here={variation.id === path.at(-1)}
        depth={depth}
        tag={depth === 0 && here !== undefined ? <NowPlaying /> : undefined}
      />
    ),
  };
  return (
    <View style={styles.opening}>
      <FoldBranch
        node={root}
        depth={0}
        // The heading keeps the chevron's column too, so its name lines up with its variations'.
        gutter
        folding={folding}
        footer={
          <View style={[spacing.credits, lastOfSide && styles.lastOfSideCredits]}>
            <SourceCredits sources={opening.sources} />
          </View>
        }
      />
    </View>
  );
}

function NowPlaying() {
  return (
    <Badge variant="soft" tone="accent" size="sm">
      {/* Plain text, so it keeps the badge's ink and size and adds only the capitals. */}
      <RNText style={styles.nowText}>Now playing</RNText>
    </Badge>
  );
}

/**
 * A variation as a row of the program: its name, a dotted leader, its moves.
 * On a narrow page the moves drop below, right-aligned. The variation the
 * board was in (`here`) is marked, and goes back to the board as it was;
 * any other opens the board's page at its line. `depth` 0 is the opening's
 * own heading, with `tag` beside its name.
 */
function LineLink({
  lesson,
  variation,
  here,
  depth,
  tag,
}: {
  readonly lesson: LessonId;
  readonly variation: ListedVariation;
  readonly here: boolean;
  readonly depth: number;
  readonly tag?: ReactNode;
}) {
  const router = useRouter();
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const { accent, neutral } = color.tones;
  const href = variationHref(lesson, variation.id);
  // The list opens on where the board was, however far down it is.
  const row = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (here) scrollIntoView(row.current);
  }, [here]);
  return (
    <Link
      href={href}
      asChild
      onPress={(event) => {
        if (!plainPress(event)) return;
        event.preventDefault();
        // Another line leaves the list for the board as if picked there.
        goBack(router, href, here ? undefined : href);
      }}
    >
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${variation.name}, ${variation.line}${here ? ', where you are: back to your game' : ''}`}
        style={styles.link}
      >
        {({ hovered, pressed }) => {
          const ink = here ? accent.text : color.textPrimary;
          return (
            <View
              ref={row}
              style={[
                styles.row,
                here && { backgroundColor: accent.subtle },
                (hovered || pressed) && {
                  backgroundColor: here ? accent.subtleHover : neutral.subtle,
                },
              ]}
            >
              {here ? <View style={[styles.dot, { backgroundColor: accent.solid }]} /> : null}
              <View style={styles.name}>
                <Text
                  role={nameRole(depth)}
                  style={[depth === 0 && styles.openingName, { color: ink }]}
                >
                  {variation.name}
                </Text>
                {tag}
              </View>
              <View style={[styles.leader, { borderBottomColor: neutral.border }]} />
              <Text role="caption" tone="secondary" style={styles.line}>
                <Notation>{variation.line}</Notation>
              </Text>
            </View>
          );
        }}
      </Pressable>
    </Link>
  );
}

/** Scrolls the page so `row` is in the middle of the window (web only: a native row has no DOM node). */
function scrollIntoView(row: ComponentRef<typeof View> | null) {
  const node = row as unknown as { scrollIntoView?: (options: object) => void } | null;
  node?.scrollIntoView?.({ block: 'center' });
}

const DOT = 8;
const ROW_PAD = 8;
/** A row's name, by depth: the opening's heading, a variation, a sub-variation. */
const NAME_ROLE = ['headingLg', 'body', 'bodySm'] as const;
const nameRole = (depth: number) => NAME_ROLE[Math.min(depth, 2)];

const OPENING_GAP = narrowLength('opening-gap', 28);
/** Space below an open opening, its credits' last line, on every page. */
const AFTER_OPEN = 28;
const STYLES = narrowStyles((px) => ({
  openings: { gap: px(OPENING_GAP) },
  // The credits make up what a narrow page's gap leaves out, so an open opening stands apart.
  credits: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: px(OPENING_GAP.times(-1).plus(AFTER_OPEN)),
  },
}));

const styles = StyleSheet.create({
  content: { ...textColumn, gap: 40 },
  side: { gap: 28 },
  sideHead: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 8 },
  opening: { gap: 6 },
  openingName: { fontFamily: fonts.display },
  nowText: { textTransform: 'uppercase', letterSpacing: 1.2 },
  // Below a side's last opening, the space between sides, or the page's end, follows instead.
  lastOfSideCredits: { paddingBottom: 0 },
  link: { flex: 1, borderRadius: 8, outlineOffset: -2 },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
    rowGap: 2,
    paddingHorizontal: 10,
    paddingVertical: ROW_PAD,
    borderRadius: 8,
  },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, alignSelf: 'center' },
  name: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  // Dots from the name to the moves, as a printed program sets its pages.
  leader: {
    flexGrow: 1,
    minWidth: 24,
    borderBottomWidth: 1,
    borderStyle: 'dotted',
    alignSelf: 'center',
    marginTop: 6,
  },
  line: { fontFamily: fonts.mono, fontSize: 13, marginLeft: 'auto', textAlign: 'right' },
});

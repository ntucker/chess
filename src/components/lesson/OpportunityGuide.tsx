import Ionicons from '@expo/vector-icons/Ionicons';
import { Badge, Pressable, Surface, Text, useTheme } from '@reactive/silk-native';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { percent } from '@/analysis/quality';
import { Eyebrow } from '@/components/Eyebrow';
import { FoldBranch, type Folding } from '@/components/FoldTree';
import { IconActions } from '@/components/IconActions';
import { Notation } from '@/components/Notation';
import { Tip } from '@/components/Tip';
import { type Color, colorName, numberedMove } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import {
  type GuideMove,
  type GuideReply,
  matesAfter,
  type OpportunityGuide as Guide,
} from '@/lesson/opportunityGuide';
import type { Density } from '@/theme/Narrow';
import { fonts, lineHeightOf } from '@/theme/theme';

import { MATE_MARK, Meters, type MeterValues, spokenMeters } from './OpportunityMeters';

interface Props {
  readonly guide: Guide;
  /** The opponent's color, whose replies the tree lists. */
  readonly opponent: Color;
  /** The opportunity's meters, as its row in the list reads them. */
  readonly meters: MeterValues;
  /** The position the board shows: the row that reaches it is marked. */
  readonly here: PositionKey;
  /** The learner picks a row: the game goes to that branch, `path` the moves from the set-up. */
  readonly onJump: (path: readonly Uci[]) => void;
  /** Back to the list, as the game was left. */
  readonly onBack: () => void;
  readonly density: Density;
}

/**
 * An opened opportunity, in the list's place (docs/plans/opportunity-guide.md):
 * a back button, its name (the entering move, until set-ups have names) and
 * meters, then its tree, open: "Get there", the route to the set-up, then
 * each of the opponent's replies walked to its end, every opponent move with
 * its share in the band and none of the learner's. A mistake is red with a
 * "?", its cost beside it (or # where it is mated), the learner's answer
 * green; a shield marks the best defence. Each branch folds (›). Pressing a
 * row takes the game to it, as the scoresheet does.
 */
export function OpportunityGuide({
  guide,
  opponent,
  meters,
  here,
  onJump,
  onBack,
  density,
}: Props) {
  const name = numberedMove(guide.entering.san, guide.entering.ply, '…');
  const folding = useGuideFolding(here, onJump, density);
  return (
    <View style={styles.guide}>
      <View style={styles.head}>
        <IconActions actions={[{ icon: 'arrow-back', tip: 'Back to the list', onPress: onBack }]} />
        <View
          style={styles.title}
          accessible
          accessibilityRole="header"
          accessibilityLabel={['Opportunity', name, ...spokenMeters(meters)].join(', ')}
        >
          <Eyebrow>Opportunity</Eyebrow>
          <Text role="headingSm" numberOfLines={1}>
            <Notation>{name}</Notation>
          </Text>
        </View>
        <Meters {...meters} meter={styles.meter} />
      </View>
      <Surface elevation="sunken" border="subtle" radius="md" style={styles.card}>
        <Section label="Get there" />
        <RouteRow guide={guide} here={here} onJump={onJump} />
        <Section label={`${colorName(opponent)}'s replies`} />
        {guide.replies.map((reply) => (
          <FoldBranch key={reply.id} node={reply} depth={0} gutter folding={folding} />
        ))}
      </Surface>
    </View>
  );
}

/** How the guide's tree folds (`FoldBranch`): every branch open at first. */
function useGuideFolding(
  here: PositionKey,
  onJump: (path: readonly Uci[]) => void,
  density: Density,
): Folding<GuideReply> {
  return {
    children: (reply) => reply.replies,
    key: (reply) => reply.id,
    startsOpen: () => true,
    toggleLabel: (reply) => `Lines after ${reply.move.san}`,
    lineHeight: () => 2 * ROW_PAD + lineHeightOf('bodySm'),
    row: (reply) => (
      <ReplyRow reply={reply} here={here} onJump={onJump} compact={density === 'compact'} />
    ),
  };
}

/** A small heading inside the tree's card. */
function Section({ label }: { readonly label: string }) {
  return (
    <View style={styles.section}>
      <Eyebrow>{label}</Eyebrow>
    </View>
  );
}

/** "Get there": the opponent's move before the entering move, with its share, then the entering move. */
function RouteRow({
  guide: { before, entering, key },
  here,
  onJump,
}: {
  readonly guide: Guide;
  readonly here: PositionKey;
  readonly onJump: (path: readonly Uci[]) => void;
}) {
  return (
    <View style={styles.routeRow}>
      <View style={styles.gutter} />
      <GuideRow
        mark={{ icon: 'return-down-forward', tip: 'Get there', tone: 'secondary' }}
        theirs={before && { move: before }}
        ours={entering}
        share={before?.share}
        here={here === key}
        label={['Get there', before && movePhrase(before), movePhrase(entering)]}
        onPress={() => onJump([])}
      />
    </View>
  );
}

/** One of the opponent's replies as a row of the tree. */
function ReplyRow({
  reply,
  here,
  onJump,
  compact,
}: {
  readonly reply: GuideReply;
  readonly here: PositionKey;
  readonly onJump: (path: readonly Uci[]) => void;
  readonly compact: boolean;
}) {
  const { move, answer, share, cost, best, end } = reply;
  const mistake = cost !== undefined;
  return (
    <GuideRow
      mark={
        best
          ? { icon: 'shield-half-outline', tip: 'The best defence', tone: 'accent' }
          : mistake
            ? { icon: 'close', tip: 'A mistake', tone: 'danger' }
            : undefined
      }
      theirs={{ move, mistake }}
      ours={answer}
      share={share}
      best={best}
      cost={end === 'mate' ? undefined : cost}
      mates={end === 'mate'}
      here={here === reply.next}
      compact={compact}
      label={[
        movePhrase(move),
        mistake && 'a mistake',
        best && 'the best defence',
        answer && `answered ${movePhrase(answer)}`,
        end === 'mate' && 'mate',
      ]}
      onPress={() => onJump(reply.path)}
    />
  );
}

type Mark = {
  readonly icon: ComponentProps<typeof Ionicons>['name'];
  readonly tip: string;
  readonly tone: 'secondary' | 'accent' | 'danger';
};

/**
 * A row of the guide: its margin mark, the opponent's move (red with "?"
 * where a mistake) and the learner's answer (green, "!" after a mistake),
 * then on the right the opponent move's share and any chips: "best", the
 * mistake's cost, # for mate.
 */
function GuideRow({
  mark,
  theirs,
  ours,
  share,
  best,
  cost,
  mates,
  here,
  compact,
  label,
  onPress,
}: {
  readonly mark?: Mark;
  readonly theirs?: { readonly move: GuideMove; readonly mistake?: boolean };
  readonly ours?: GuideMove;
  readonly share?: number;
  readonly best?: boolean;
  readonly cost?: number;
  readonly mates?: boolean;
  readonly here: boolean;
  readonly compact?: boolean;
  readonly label: readonly (string | false | undefined)[];
  readonly onPress: () => void;
}) {
  const { color } = useTheme().theme.semantic;
  const { accent, danger, success, neutral } = color.tones;
  const markColor = {
    secondary: color.textSecondary,
    accent: accent.text,
    danger: danger.text,
  };
  const mistake = !!theirs?.mistake;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        ...label,
        share !== undefined && `${shareText(share)} of games`,
        cost !== undefined && `gives away ${percent(cost)}`,
        here && 'where the board is',
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint="Takes the board to this line"
      onPress={onPress}
      style={({ hovered, pressed }) => [
        styles.row,
        compact && styles.compactRow,
        here && { boxShadow: `inset 3px 0 0 ${accent.solid}` },
        (hovered || pressed) && { backgroundColor: neutral.subtle },
      ]}
    >
      <View style={styles.mark} aria-hidden>
        {mark ? (
          <Tip tip={mark.tip}>
            <Ionicons name={mark.icon} size={14} color={markColor[mark.tone]} />
          </Tip>
        ) : null}
      </View>
      <Text role="bodySm" numberOfLines={1} style={styles.moves} aria-hidden>
        {theirs ? (
          <Text style={mistake && { color: danger.text }}>
            <Notation>{`${numberedMove(theirs.move.san, theirs.move.ply, '…')}${mistake ? '?' : ''}`}</Notation>
          </Text>
        ) : null}
        {theirs && ours ? ' ' : null}
        {ours ? (
          <Text style={{ color: success.text }}>
            <Notation>{`${answerName(ours, !theirs)}${mistake ? '!' : ''}`}</Notation>
          </Text>
        ) : null}
      </Text>
      <View style={styles.end} aria-hidden>
        {share === undefined ? null : (
          <Text role="caption" tone="secondary" style={styles.share}>
            {shareText(share)}
          </Text>
        )}
        {best ? <Chip tone="accent">best</Chip> : null}
        {cost === undefined ? null : <Chip tone="danger">{`−${Math.round(cost * 100)}`}</Chip>}
        {mates ? (
          <Text role="caption" style={[styles.mate, { color: danger.text }]}>
            {MATE_MARK}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/** A small chip on a row's right. */
function Chip({
  tone,
  children,
}: {
  readonly tone: 'accent' | 'danger';
  readonly children: string;
}) {
  return (
    <Badge variant="soft" tone={tone} size="sm">
      {children}
    </Badge>
  );
}

/** A share as a whole percent, and under 1% as "<1%", so a counted move never reads 0%. */
const shareText = (share: number) => (share > 0 && share < 0.005 ? '<1%' : percent(share));

/**
 * The learner's move after the opponent's: White's numbered, Black's bare
 * after White's ("6.Bg5 Nxe4"), and numbered where it starts the row.
 */
const answerName = ({ san, ply }: GuideMove, starts: boolean) =>
  starts || ply % 2 === 1 ? numberedMove(san, ply, '…') : san;

/** A move said aloud: "6.Bg5". */
const movePhrase = ({ san, ply }: GuideMove) => numberedMove(san, ply, '…');

/**
 * A set-up's line as cause and effect, for its row in the list: the
 * opponent's move before it with its share, the entering move, then its
 * likeliest mistake with its share and the learner's answer, # where that
 * line mates, and "+n" for its other mistakes there. Example:
 * "after 5.d3 36%: 5…Bc5 · 6.Bg5? 15% Nxe4! #".
 */
export function GuideCause({ guide }: { readonly guide: Guide }) {
  const { color } = useTheme().theme.semantic;
  const { danger, success } = color.tones;
  const { before, entering } = guide;
  const mistakes = guide.replies.filter(({ cost }) => cost !== undefined);
  const [likeliest] = mistakes;
  return (
    <Text role="caption" tone="secondary" numberOfLines={1} style={styles.cause}>
      {before ? (
        <>
          {'after '}
          <Notation>{movePhrase(before)}</Notation>
          {before.share === undefined ? null : ` ${shareText(before.share)}`}
          {': '}
        </>
      ) : null}
      <Notation>{movePhrase(entering)}</Notation>
      {likeliest ? (
        <>
          {' · '}
          <Text style={{ color: danger.text }}>
            <Notation>{`${movePhrase(likeliest.move)}?`}</Notation>
          </Text>
          {likeliest.share === undefined ? null : ` ${shareText(likeliest.share)}`}
          {likeliest.answer ? (
            <>
              {' '}
              <Text style={{ color: success.text }}>
                <Notation>{`${answerName(likeliest.answer, false)}!`}</Notation>
              </Text>
            </>
          ) : null}
          {matesAfter(likeliest) ? (
            <Text style={[styles.mate, { color: danger.text }]}>{` ${MATE_MARK}`}</Text>
          ) : null}
          {mistakes.length > 1 ? ` +${mistakes.length - 1}` : null}
        </>
      ) : null}
    </Text>
  );
}

/** The likeliest mistake of `guide`'s set-up, said aloud. */
export const spokenCause = (guide: Guide) => {
  const likeliest = guide.replies.find(({ cost }) => cost !== undefined);
  return likeliest && `likeliest mistake ${movePhrase(likeliest.move)}`;
};

const ROW_PAD = 7;

const styles = StyleSheet.create({
  guide: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38 },
  title: { flex: 1, minWidth: 0 },
  meter: { width: 44, gap: 3 },
  card: { overflow: 'hidden', paddingVertical: 6, paddingRight: 6 },
  section: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 },
  routeRow: { flexDirection: 'row' },
  gutter: { width: 28 },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: ROW_PAD,
    paddingRight: 8,
    borderRadius: 6,
    outlineOffset: -2,
  },
  compactRow: { minHeight: 36 },
  mark: { width: 18, alignItems: 'center' },
  moves: { flex: 1, minWidth: 0, fontFamily: fonts.mono },
  end: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  share: { fontFamily: fonts.mono },
  mate: { fontWeight: '600' },
  cause: { fontFamily: fonts.mono },
});

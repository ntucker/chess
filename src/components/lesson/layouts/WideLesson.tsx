import { Inline, Separator } from '@reactive/silk-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Eyebrow, useLabelled, useSections } from '@/components/Eyebrow';
import { GameLink } from '@/components/GameLink';
import { PanelTabs } from '@/components/PanelTabs';
import { ScoresheetReview } from '@/components/ReviewLinks';
import { Scoresheet, ScoresheetTitle } from '@/components/Scoresheet';
import { ShareLink } from '@/components/ShareLink';
import { HeadingTip } from '@/components/Tip';
import { PROGRAM_ABOVE, PROGRAM_COLUMN_GAP } from '@/components/Stage';
import { FadingScroll } from '@/theme/Narrow';

import { CandidateList } from '../CandidateList';
import { CueCard, OpportunityCard } from '../CueCards';
import { IdeaCard } from '../IdeaCard';
import { OpportunityPlaceholder } from '../OpportunityList';
import { OpportunityPanel } from '../OpportunityPanel';
import { PointingArea } from '../PointingArea';
import { TrapCard } from '../TrapCard';
import type { LessonScreenModel } from '../useLessonScreen';
import { LessonHeadline } from './LessonHeadline';

type Tab = 'next' | 'opportunities';

const TABS = [
  { value: 'next', label: 'Next move', icon: 'play-outline' },
  { value: 'opportunities', label: 'Opportunities', icon: 'sparkles' },
] as const;

/** The lesson's column's width beside the opportunities, from its least to its most. */
const LESSON_WIDTH = { least: 290, most: 400 } as const;
/** The opportunities' least width: the narrowest their rows fit in. */
const OPPORTUNITIES_LEAST = 400;
/** Space between the tabs' hairline and the column under them. */
const TABS_CLEARANCE = 16;
/**
 * The moves' least height, for `rows` of them: the heading and two rows (two
 * lines each, as measured on the web) over the fade, so at least two replies
 * show however long the idea.
 */
const movesFloor = (rows: number) => 36 + Math.min(rows, 2) * 59 + 16;
/** The panel's least width for the opportunities beside the lesson's column, not under a tab. */
const COLUMNS_LEAST = LESSON_WIDTH.least + PROGRAM_COLUMN_GAP + OPPORTUNITIES_LEAST;

/**
 * The lesson's panel beside the board (Stage's `fitted`), as tall as the
 * board and its bar, so nothing in it pushes the board away. Its column
 * splits the height between the next move (any card, the moves, the idea)
 * and the scoresheet, each scrolling on its own. The opportunities are a
 * second column where the panel is wide enough, else a tab over the
 * column's place: tabs sit above the panel, level with the opponent's bar,
 * so either column's top lines up with the board. Both stay mounted, so
 * each keeps where it is scrolled to.
 */
export function WideLesson({ model }: { readonly model: LessonScreenModel }) {
  const { opportunities } = model;
  // Whether the opportunities fit beside the column: drawn once measured, so a narrow panel never
  // shows the columns first.
  const [columns, setColumns] = useState<boolean>();
  // A guide opening, from its row or the address, shows the opportunities' tab.
  const guide = opportunities?.opened?.guide.key;
  const [tab, setTab] = useState<Tab>('next');
  const [shownGuide, setShownGuide] = useState<string>();
  if (guide !== shownGuide) {
    setShownGuide(guide);
    if (guide) setTab('opportunities');
  }
  const tabbed = !!opportunities && !columns;
  const hidden = (shown: Tab) => tabbed && tab !== shown && styles.hidden;
  const sections = useSections();
  return (
    <View
      style={styles.panel}
      onLayout={(event) => setColumns(event.nativeEvent.layout.width >= COLUMNS_LEAST)}
    >
      {columns === undefined ? null : (
        <>
          {tabbed ? (
            <PanelTabs
              label="Panel"
              tabs={TABS}
              value={tab}
              onChange={setTab}
              style={styles.tabs}
            />
          ) : null}
          <View style={styles.columns}>
            <View
              style={[
                styles.lesson,
                sections,
                columns && styles.besideOpportunities,
                hidden('next'),
              ]}
            >
              <NextMove model={model} />
              <Separator />
              <ScoresheetPart model={model} />
            </View>
            {opportunities ? (
              <View style={[styles.opportunities, hidden('opportunities')]}>
                <OpportunityPanel
                  {...opportunities}
                  // A row that plays its line shows the next move, where the cue's moves and idea show.
                  onOpen={(line, key) => {
                    opportunities.onOpen(line, key);
                    setTab('next');
                  }}
                  density="comfortable"
                />
              </View>
            ) : columns ? (
              // Their room stays, so the column keeps its width, and says why it's empty.
              <View style={styles.opportunities}>
                <OpportunityPlaceholder
                  why={
                    model.settings.mode === 'practice'
                      ? 'Practice hides them: they name the answers. Explore shows them.'
                      : 'They show once your moves pick an opening.'
                  }
                />
              </View>
            ) : null}
          </View>
        </>
      )}
    </View>
  );
}

/**
 * The next move: any trap's warning or cue's card and the moves, scrolling
 * together, over the idea. The moves take their height, up to most of the
 * room but never under two rows; the idea takes the rest, scrolling past it
 * with its first note on top. Pointing at a move changes the idea, never
 * the moves' room.
 * Above them only a failure, the offer of a review, and a headline that is
 * all news (Practice's verdict, a line's end) show, its title a line with
 * its detail in a tip; the cards, the name bars and the board tell the rest.
 */
function NextMove({ model }: { readonly model: LessonScreenModel }) {
  const { trap, cue, opportunity, moves, idea, aside, headline } = model;
  const sections = useSections();
  const asideShown = !idea && !!aside;
  const told = model.status.news === undefined && !trap && !cue && !opportunity && !asideShown;
  return (
    <View style={[styles.nextMove, sections]}>
      <LessonHeadline model={model} quiet />
      {told ? <Told title={headline.title.replace(/\.$/, '')} detail={headline.detail} /> : null}
      {/* Leaving a row for the idea keeps its preview, so its notes can be pointed at. */}
      <PointingArea onLeave={model.onLeave} style={[styles.pointing, sections]}>
        {trap || cue || opportunity || moves ? (
          <FadingScroll
            style={[styles.moves, moves && { minHeight: movesFloor(model.movesShown) }]}
            contentStyle={sections}
          >
            {trap ? <TrapCard {...trap} /> : null}
            {cue ? <CueCard {...cue} /> : null}
            {opportunity ? <OpportunityCard {...opportunity} /> : null}
            {moves ? <CandidateList {...moves} density="comfortable" /> : null}
          </FadingScroll>
        ) : null}
        {idea ? (
          <FadingScroll style={styles.idea}>
            <IdeaCard {...idea} density="comfortable" />
          </FadingScroll>
        ) : aside ? (
          <Told {...aside} />
        ) : null}
      </PointingArea>
    </View>
  );
}

/**
 * A headline's title as an eyebrow, its detail in a tip: the quiet headline
 * tells both to screen readers.
 */
function Told({ title, detail }: { readonly title: string; readonly detail: string }) {
  return (
    <View aria-hidden>
      <HeadingTip tip={detail} style={styles.told}>
        <Eyebrow>{title}</Eyebrow>
      </HeadingTip>
    </View>
  );
}

/** The scoresheet under its heading, which stays put while its rows scroll. */
function ScoresheetPart({ model }: { readonly model: LessonScreenModel }) {
  const labelled = useLabelled();
  return (
    <View style={[styles.scoresheet, labelled]}>
      <Inline align="center" justify="between" wrap="nowrap">
        <ScoresheetTitle />
        <Inline align="center" gap="1" wrap="nowrap">
          {model.link ? <GameLink link={model.link} /> : null}
          <ShareLink {...model.share} />
          <ScoresheetReview {...model.review.button} />
        </Inline>
      </Inline>
      <Scoresheet {...model.scoresheet} fill />
    </View>
  );
}

/** A part that takes a share of its column's height, and no more. */
const share = (grow: number) => ({ flexGrow: grow, flexShrink: 1, flexBasis: 0, minHeight: 0 });

const styles = StyleSheet.create({
  panel: { flex: 1 },
  // In the opponent's bar's height, ending a section's gap above the column.
  tabs: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -(PROGRAM_ABOVE.height + PROGRAM_ABOVE.gap),
    height: PROGRAM_ABOVE.height + PROGRAM_ABOVE.gap - TABS_CLEARANCE,
  },
  columns: { flex: 1, flexDirection: 'row', gap: PROGRAM_COLUMN_GAP },
  lesson: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  // Beside the opportunities, it grows with them until its widest; they take the rest.
  besideOpportunities: { flexBasis: LESSON_WIDTH.least, maxWidth: LESSON_WIDTH.most },
  opportunities: { flexGrow: 1, flexShrink: 1, flexBasis: OPPORTUNITIES_LEAST, minWidth: 0 },
  hidden: { display: 'none' },
  // Shares of the column's height, whatever each holds: the next move needs the room more.
  nextMove: share(62),
  scoresheet: share(38),
  pointing: { flexGrow: 1, flexShrink: 1, minHeight: 0, overflow: 'hidden' },
  // At their height, up to most of the room but never under their floor (`movesFloor`), which wins.
  // React Native Web's scroll views grow unless told.
  moves: { flexGrow: 0, flexShrink: 1, maxHeight: '60%' },
  // The rest, whatever it holds, so pointing at a move never moves the rows.
  idea: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0 },
  // As wide as its words, so its tip opens over them alone.
  told: { alignSelf: 'flex-start' },
});

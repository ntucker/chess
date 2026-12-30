import { Separator } from '@reactive/silk-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { type PhonePage, PhonePages } from '@/components/PhonePages';
import { ScoresheetReview } from '@/components/ReviewLinks';
import { GameLink } from '@/components/GameLink';
import { ShareLink } from '@/components/ShareLink';
import type { Lesson } from '@/lesson/lesson';
import { FadingScroll } from '@/theme/Narrow';

import { CandidateList, COMPACT_INSET } from '../CandidateList';
import { CueCard, OpportunityCard } from '../CueCards';
import { IdeaAside, IdeaCard } from '../IdeaCard';
import { OpportunityPanel } from '../OpportunityPanel';
import { PointingArea } from '../PointingArea';
import { headlineNews } from '../status';
import { TrapCard } from '../TrapCard';
import type { LessonScreenModel } from '../useLessonScreen';
import { LessonHeadline } from './LessonHeadline';

/** A lesson's pages on a phone, besides the scoresheet. */
export type LessonPageName = 'lesson' | 'opportunities';

/**
 * The lesson under the board on a phone: a short headline, any trap's
 * warning or cue's card, then pages that the move pill or a sideways swipe
 * slides between (`usePages` owns which shows). The lesson's holds the
 * moves and the idea in panes side by side, each scrolling on its own, with
 * a hairline between them; past the guide, where Stockfish's moves stand in,
 * the idea's pane tells why. One swipe before it, in Explore, the list of
 * opportunities, worked out the first time it shows (a big lesson's takes a
 * moment); one after it, the scoresheet. All stay mounted, so the panes
 * keep where they're scrolled to and the notes opened in them.
 */
export function PhoneLesson({
  model,
  page,
  onPage,
  scoresheetReachable,
}: {
  readonly model: LessonScreenModel;
  readonly page: PhonePage<LessonPageName>;
  readonly onPage: (page: PhonePage<LessonPageName>) => void;
  /** Whether a swipe can reach the scoresheet's page, as the pill can. */
  readonly scoresheetReachable: boolean;
}) {
  const { moves, idea, aside, opportunities } = model;
  // The lesson whose list has shown: it stays, so swiping back to it is instant,
  // and another lesson's waits until its page shows.
  const [listedFor, setListedFor] = useState<Lesson>();
  if (page === 'opportunities' && opportunities && listedFor !== opportunities.home) {
    setListedFor(opportunities.home);
  }
  const listed = !!opportunities && listedFor === opportunities.home;
  // The pane beside the moves: the idea, else past the guide the headline's why.
  const ideaPane = idea ? (
    <IdeaCard {...idea} density="compact" />
  ) : aside ? (
    // The headline tells it to screen readers.
    <View aria-hidden>
      <IdeaAside {...aside} />
    </View>
  ) : null;
  return (
    <PhonePages
      head={
        <>
          <LessonHeadline
            model={model}
            news={headlineNews(model.status, {
              aside: !!aside,
              scoresheetShown: page === 'scoresheet',
              failed: !!model.headline.failure,
            })}
          />
          {/*
           * Above the pages, where the panel scrolls, so a long one is never clipped in a page.
           * It stays over the scoresheet too: the trap is in the position on the board.
           */}
          {model.trap ? <TrapCard {...model.trap} /> : null}
          {model.cue ? <CueCard {...model.cue} /> : null}
          {model.opportunity ? <OpportunityCard {...model.opportunity} /> : null}
        </>
      }
      before={
        opportunities
          ? {
              page: 'opportunities',
              children: listed ? (
                // A guide opening or closing starts at its top.
                <FadingScroll key={opportunities.opened?.guide.key} style={styles.list}>
                  <OpportunityPanel
                    {...opportunities}
                    shown={page === 'opportunities'}
                    // A row that plays its line opens back on the lesson's page, where the cue's moves and idea show; a guide opens on this one.
                    onOpen={(line, key) => {
                      opportunities.onOpen(line, key);
                      onPage('lesson');
                    }}
                    density="compact"
                  />
                </FadingScroll>
              ) : null,
            }
          : undefined
      }
      home="lesson"
      page={page}
      onPage={onPage}
      scoresheet={{
        ...model.scoresheet,
        actions: (
          <>
            {model.link ? <GameLink link={model.link} /> : null}
            <ShareLink {...model.share} />
            <ScoresheetReview {...model.review.button} compact />
          </>
        ),
      }}
      scoresheetReachable={scoresheetReachable}
      // Room in the page's margin for the rows' highlight (`styles.bleed`), which the pager would clip.
      bleed={COMPACT_INSET}
    >
      {/* Leaving a row for the idea keeps its preview, so its notes can be pointed at. */}
      {/* Practice can hide both, and then the panes take no room. */}
      {moves || ideaPane ? (
        <PointingArea onLeave={model.onLeave} style={styles.panes}>
          {moves ? (
            <FadingScroll
              style={[ideaPane ? styles.moves : styles.pane, styles.bleed]}
              startOver={model.path}
            >
              <CandidateList {...moves} density="compact" />
            </FadingScroll>
          ) : null}
          {moves && ideaPane ? <Separator orientation="vertical" style={styles.hairline} /> : null}
          {ideaPane ? (
            <FadingScroll style={styles.pane} contentStyle={styles.idea} startOver={model.ideaKey}>
              {ideaPane}
            </FadingScroll>
          ) : null}
        </PointingArea>
      ) : null}
    </PhonePages>
  );
}

const styles = StyleSheet.create({
  // A page's panes take its height and no more, so each pane scrolls within.
  panes: { flexGrow: 1, flexShrink: 1, flexDirection: 'row', minHeight: 0 },
  // Half, whatever its rows hold: a row, a score or a caption that lands late moves nothing
  // beside it. A row at its longest needs more than half of a narrow page's panel.
  moves: { flexGrow: 0, flexShrink: 0, width: '50%' },
  // A pane grows from no width to what the others leave: alone, all of it.
  pane: { flexGrow: 1, flexShrink: 1, width: 0, minWidth: 0 },
  // The list takes the page's height and no more, so it scrolls within.
  list: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
  // The rows' highlight reaches into the page's margin, so their moves line up with the headline.
  bleed: { marginLeft: -COMPACT_INSET },
  hairline: { marginTop: 6, marginBottom: 20, marginLeft: 6, marginRight: 14 },
  idea: { paddingTop: 2 },
});

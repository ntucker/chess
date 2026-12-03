import { Inline, Separator, Stack } from '@reactive/silk-native';

import { useLabelled, useSections } from '@/components/Eyebrow';
import { OpponentChoice } from '@/components/OpponentChoice';
import { Scoresheet, ScoresheetTitle } from '@/components/Scoresheet';
import { ScoresheetReview } from '@/components/ReviewLinks';
import { GameLink } from '@/components/GameLink';
import { ShareLink } from '@/components/ShareLink';

import { CandidateList } from '../CandidateList';
import { CueCard, OpportunityCard } from '../CueCards';
import { IdeaCard } from '../IdeaCard';
import { LessonControls } from '../LessonControls';
import { OpportunityPanel } from '../OpportunityPanel';
import { PointingArea } from '../PointingArea';
import { TrapCard } from '../TrapCard';
import type { LessonScreenModel } from '../useLessonScreen';
import { LessonHeadline } from './LessonHeadline';

/**
 * The lesson's panel beside the board: the headline, any trap or cue's card,
 * the moves over the idea, any list of opportunities, the scoresheet, then
 * the settings. An opened opportunity's guide comes before the moves, so it
 * stays beside the board as they are played.
 */
export function WideLesson({ model }: { readonly model: LessonScreenModel }) {
  const labelled = useLabelled();
  const sections = useSections();
  const guiding = !!model.opportunities?.opened;
  return (
    <Stack style={sections}>
      <LessonHeadline model={model} />
      <Separator />
      {model.trap ? <TrapCard {...model.trap} /> : null}
      {model.cue ? <CueCard {...model.cue} /> : null}
      {model.opportunity ? <OpportunityCard {...model.opportunity} /> : null}
      {/* An opened guide stays beside the board, its rows opening as the moves are played. */}
      {model.opportunities && guiding ? (
        <>
          <OpportunityPanel {...model.opportunities} density="comfortable" />
          <Separator />
        </>
      ) : null}
      {/* Leaving a row for the idea card keeps its preview, so its notes can be pointed at. */}
      {model.moves || model.idea ? (
        <PointingArea onLeave={model.onLeave} style={sections}>
          {model.moves ? <CandidateList {...model.moves} density="comfortable" /> : null}
          {model.idea ? <IdeaCard {...model.idea} density="comfortable" /> : null}
        </PointingArea>
      ) : null}
      {model.opportunities && !guiding ? (
        <>
          <Separator />
          <OpportunityPanel {...model.opportunities} density="comfortable" />
        </>
      ) : null}
      <Separator />
      <Stack style={labelled}>
        <Inline align="center" justify="between" wrap="nowrap">
          <ScoresheetTitle />
          <Inline align="center" gap="1" wrap="nowrap">
            {model.link ? <GameLink link={model.link} /> : null}
            <ShareLink {...model.share} />
            <ScoresheetReview {...model.review.button} />
          </Inline>
        </Inline>
        <Scoresheet {...model.scoresheet} />
      </Stack>
      <Separator />
      <LessonControls {...model.settings} />
      <OpponentChoice />
    </Stack>
  );
}

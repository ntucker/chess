import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconActions } from '@/components/IconActions';
import type { OpportunityGuide } from '@/lesson/opportunityGuide';

import { PastNote, shownNoteKey } from './IdeaCard';
import { GuideTitle } from './OpportunityGuide';
import { ToneCard } from './ToneCard';

/** The guide's note on a cue's mistake, once its punishment lands, with its play-through. */
type MistakeNote = ComponentProps<typeof PastNote>;

/** What the lesson screen shows of the cue the board is in, in Explore (`LessonScreenModel.cue`). */
export interface CueModel {
  /** The guide of the cue's set-up, which the card opens, unless an opened guide's tree holds it (`cueGuide`). */
  readonly guide?: {
    readonly guide: OpportunityGuide;
    readonly onOpen: () => void;
  };
  readonly note?: MistakeNote;
}

/**
 * The cue the board is in, in Explore, where the trap card would be: the
 * opportunity it belongs to, which opens its guide (inside an opened guide
 * that holds it, the tree marks where the board is instead), then the
 * guide's note on the mistake once the punishment lands. The headline above names the mistake;
 * every hint shows as usual.
 */
export function CueCard({ guide, note }: CueModel) {
  return (
    <ToneCard tone="accent">
      {guide ? (
        <View style={styles.guide}>
          <GuideTitle guide={guide.guide} />
          <IconActions
            actions={[{ icon: 'arrow-forward', tip: 'Open its guide', onPress: guide.onOpen }]}
          />
        </View>
      ) : null}
      {note ? <PastNote {...note} /> : null}
    </ToneCard>
  );
}

interface OpportunityProps {
  /** The learner's move punished the mistake (`ReachedCue.found`). */
  readonly found: boolean;
  /** The other side's mistake, as the scoresheet writes it: "Nxe5". */
  readonly mistake: string;
  /** The line's reply, which punishes it: "c6". */
  readonly reply: string;
  /** The learner's move at the cue: "c6", or a miss such as "a6". */
  readonly tried: string;
  /** The line's payoff move the learner missed after punishing it (`missedPayoff`): "Qxe5". */
  readonly payoff?: string;
  /** The guide's notes on the mistake, once the learner has none of its moves left to play. */
  readonly notes: readonly MistakeNote[];
}

/**
 * In Practice, after the learner's move at a cue: whether it punished the
 * other side's mistake, and if not, the move that does; once punished, the
 * payoff move the learner missed, if any. The guide's notes on the mistake
 * show once the learner has played its line. Practice's take-back gives the
 * cue another try.
 */
export function OpportunityCard({ found, mistake, reply, tried, payoff, notes }: OpportunityProps) {
  return (
    <ToneCard {...opportunityTone({ found, mistake, reply, tried, payoff })}>
      {notes.map((note) => (
        <PastNote key={shownNoteKey(note.shown)} {...note} />
      ))}
    </ToneCard>
  );
}

/** The card's tone and heading: green only when the learner played the whole line. */
function opportunityTone({
  found,
  mistake,
  reply,
  tried,
  payoff,
}: Omit<OpportunityProps, 'notes'>): Pick<ComponentProps<typeof ToneCard>, 'tone' | 'heading'> {
  if (!found)
    return {
      tone: 'danger',
      heading: { icon: 'close-circle', title: `${mistake} was a mistake: ${reply} punishes it.` },
    };
  if (payoff)
    return {
      tone: 'danger',
      heading: {
        icon: 'close-circle',
        title: `You punished ${mistake} with ${tried}, but missed ${payoff}.`,
      },
    };
  return {
    tone: 'success',
    heading: { icon: 'checkmark-circle', title: `You punished ${mistake} with ${tried}.` },
  };
}

const styles = StyleSheet.create({
  guide: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

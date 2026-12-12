import { Stack } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { ExternalLink } from '@/components/ExternalLink';
import { NoticeRow } from '@/components/NoticeRow';
import { Page } from '@/components/Page';
import { PageIntro, textColumn } from '@/components/PageIntro';
import { SOURCE_URL } from '@/components/SourceLink';
import { STAGE_MAX } from '@/components/Stage';
import { NOTICE_GROUPS } from '@/licenses/notices';

/**
 * The Licenses page (/licenses): the engines, pieces, board code and fonts
 * the app ships, as a printed program credits its company, each opening its
 * license in full (src/licenses/notices.ts).
 */
export function Licenses() {
  const labelled = useLabelled();
  return (
    <Page
      title="Licenses · Opening Night"
      header={{ place: { name: 'Licenses' }, back: { href: '/', label: 'Back to the board' } }}
      maxWidth={STAGE_MAX}
    >
      <View style={styles.content}>
        <PageIntro eyebrow="Credits" title="Licenses">
          Opening Night is built with the work of others, each shared under its own license. Its own{' '}
          <ExternalLink url={SOURCE_URL}>source code</ExternalLink> is Apache-2.0; with the GPL-3.0
          code below, the app as a whole is distributed under the GPL-3.0.
        </PageIntro>
        {NOTICE_GROUPS.map(({ title, notices }) => (
          <Stack key={title} style={labelled}>
            <Eyebrow>{title}</Eyebrow>
            <View>
              {notices.map((notice) => (
                <NoticeRow key={notice.id} notice={notice} />
              ))}
            </View>
          </Stack>
        ))}
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: { ...textColumn, maxWidth: 680, gap: 32 },
});

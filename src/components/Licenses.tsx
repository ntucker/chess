import { AsyncBoundary, useSuspense } from '@data-client/react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { a11yState, Button, Pressable, Stack, Text, useTheme } from '@reactive/silk-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Eyebrow, useLabelled } from '@/components/Eyebrow';
import { ExternalLink } from '@/components/ExternalLink';
import { Page } from '@/components/Page';
import { PageIntro, textColumn } from '@/components/PageIntro';
import { STAGE_MAX } from '@/components/Stage';
import { NewVersionError, reload } from '@/files/newVersion';
import { licenseParagraphs, NOTICE_GROUPS, type Notice } from '@/licenses/notices';
import { getLicenseText } from '@/resources/licenses';
import { fonts } from '@/theme/theme';

/**
 * The Licenses page (/licenses): the engines, pieces, board code and fonts
 * the app ships, as a printed program credits its company, each opening to
 * its license in full (src/licenses/notices.ts).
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
          Opening Night is built with the work of others, each shared under its own license. Open
          one to read its license in full.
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

/** A notice's name, license and author, opening to its project's link and its license's text. */
function NoticeRow({ notice }: { readonly notice: Notice }) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.notice, { borderBottomColor: color.tones.neutral.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${notice.name}, ${notice.license}`}
        {...a11yState({ expanded: open })}
        onPress={() => setOpen(!open)}
        style={styles.toggle}
      >
        {({ hovered, pressed }) => (
          <View
            style={[
              styles.row,
              (hovered || pressed) && { backgroundColor: color.tones.neutral.subtle },
            ]}
          >
            <View style={styles.heading}>
              <Text role="body" style={styles.name}>
                {notice.name}
              </Text>
              <View style={[styles.leader, { borderBottomColor: color.tones.neutral.border }]} />
              <Text role="caption" tone="secondary" style={styles.license}>
                {notice.license}
              </Text>
              <Ionicons
                name={open ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={hovered || pressed ? color.textPrimary : color.textSecondary}
              />
            </View>
            <Text role="caption" tone="secondary">
              {notice.role} · {notice.by}
            </Text>
          </View>
        )}
      </Pressable>
      {open ? (
        <View style={styles.body}>
          <Text role="caption" tone="secondary">
            <ExternalLink url={notice.url}>{siteName(notice.url)}</ExternalLink>
          </Text>
          <AsyncBoundary
            fallback={
              <Text role="caption" tone="secondary">
                Loading…
              </Text>
            }
            errorComponent={LicenseFailure}
          >
            <LicenseText notice={notice} />
          </AsyncBoundary>
        </View>
      ) : null}
    </View>
  );
}

function LicenseText({ notice }: { readonly notice: Notice }) {
  const text = useSuspense(getLicenseText, notice.id);
  return (
    <Stack gap="2" accessibilityLabel={`${notice.name}’s license`}>
      {licenseParagraphs(text).map((paragraph, i) => (
        <Text key={i} role="caption">
          {paragraph}
        </Text>
      ))}
    </Stack>
  );
}

/** Why the text didn't load, with a reload when a newer deploy removed its file. */
function LicenseFailure({ error }: { readonly error: Error }) {
  return (
    <Stack gap="2" align="start">
      <Text role="caption" tone="secondary">
        {error.message}
      </Text>
      {error instanceof NewVersionError ? <Button onPress={reload}>Reload</Button> : null}
    </Stack>
  );
}

/** A link's site and path, without its scheme: "github.com/niklasf/chessops". */
const siteName = (url: string) => url.replace(/^https?:\/\//, '');

const styles = StyleSheet.create({
  content: { ...textColumn, maxWidth: 680, gap: 32 },
  notice: { borderBottomWidth: StyleSheet.hairlineWidth },
  toggle: { borderRadius: 8, outlineOffset: -2 },
  row: { gap: 2, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontFamily: fonts.display, fontSize: 19, flexShrink: 1 },
  // Dots from the name to its license, as a printed program sets its pages.
  leader: {
    flexGrow: 1,
    minWidth: 24,
    borderBottomWidth: 1,
    borderStyle: 'dotted',
    marginTop: 6,
  },
  license: { fontFamily: fonts.mono },
  body: { gap: 12, paddingHorizontal: 10, paddingBottom: 20 },
});

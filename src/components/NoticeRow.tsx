import { AsyncBoundary, useSuspense } from '@data-client/react';
import { Button, Pressable, Stack, Text, useTheme } from '@reactive/silk-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ExternalLink } from '@/components/ExternalLink';
import { Footnote } from '@/components/Footnote';
import { Leader } from '@/components/Leader';
import { Sheet } from '@/components/Sheet';
import { NewVersionError } from '@/files/newVersion';
import { reload } from '@/files/reload';
import type { Notice } from '@/licenses/notices';
import { getLicense } from '@/resources/licenses';
import { fonts } from '@/theme/theme';
import { Icon } from '@/components/Icon';

/**
 * A notice's name, license, role and author, opening a sheet with its
 * project's link and its license in full, which scrolls on its own so the
 * list stays where it was.
 */
export function NoticeRow({ notice }: { readonly notice: Notice }) {
  const { theme } = useTheme();
  const { color } = theme.semantic;
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.notice, { borderBottomColor: color.tones.neutral.border }]}>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.toggle}>
        {({ hovered, pressed }) => {
          const active = hovered || pressed;
          return (
            <View style={[styles.row, active && { backgroundColor: color.tones.neutral.subtle }]}>
              <View style={styles.heading}>
                <Text role="body" style={styles.name}>
                  {notice.name}
                </Text>
                <Leader />
                <Text role="caption" tone="secondary" style={styles.license}>
                  {notice.license}
                </Text>
                <Icon
                  name="chevron-forward"
                  size={14}
                  color={active ? color.textPrimary : color.textSecondary}
                />
              </View>
              <Text role="caption" tone="secondary">
                {notice.role} · {notice.by}
              </Text>
            </View>
          );
        }}
      </Pressable>
      {/* Not gated on `open`: Sheet mounts its content only while it shows, sliding out
          included, and a gate here would blank the text as the sheet slides away. */}
      <Sheet open={open} title={notice.name} onClose={() => setOpen(false)}>
        <Stack gap="4">
          <Footnote>
            <ExternalLink url={notice.url}>{siteName(notice.url)}</ExternalLink>
          </Footnote>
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
        </Stack>
      </Sheet>
    </View>
  );
}

function LicenseText({ notice }: { readonly notice: Notice }) {
  const paragraphs = useSuspense(getLicense, notice.id);
  return (
    <Stack gap="2" accessibilityLabel={`${notice.name}’s license`}>
      {paragraphs.map((paragraph, i) => (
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
  notice: { borderBottomWidth: StyleSheet.hairlineWidth },
  toggle: { borderRadius: 8, outlineOffset: -2 },
  row: { gap: 2, paddingHorizontal: 10, paddingVertical: 10, borderRadius: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontFamily: fonts.display, fontSize: 19, flexShrink: 1 },
  license: { fontFamily: fonts.mono },
});

import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { SiteMark } from '@/components/sites/SiteMark';
import type { GameSite } from '@/game/origin';

/** `site`'s mark, and beside it, over the rest of the width, what `site` has for the learner. */
export function SiteRow({
  site,
  children,
}: {
  readonly site: GameSite;
  readonly children: ReactNode;
}) {
  return (
    <View style={styles.row}>
      <SiteMark site={site} />
      <View style={styles.grow}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 4 },
  grow: { flex: 1, minWidth: 0 },
});

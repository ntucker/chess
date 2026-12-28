import { oklch } from '@reactive/silk-core/color';
import { StyleSheet, View } from 'react-native';

import { PieceGlyph } from '@/components/PieceGlyph';
import type { GameSite } from '@/game/origin';
import type { Color } from '@/game/replay';
import { pieceColors } from '@/theme/pieceColors';

/** A site's mark: lichess's knight on a light disc, chess.com's pawn on green. */
export function SiteMark({ site }: { readonly site: GameSite }) {
  const { style, piece } = SITE_MARKS[site];
  return (
    <View role="img" aria-label={site} style={[styles.mark, style]}>
      <PieceGlyph role={piece.role} color={piece.color} size={14} />
    </View>
  );
}

/** chess.com's green, behind its pawn. */
const CHESSCOM_GREEN = oklch(0.62, 0.13, 140);

/** How each site's mark looks: its disc, and its piece. */
const SITE_MARKS: Record<
  GameSite,
  {
    style: { borderRadius: number; backgroundColor: string };
    piece: { role: 'knight' | 'pawn'; color: Color };
  }
> = {
  lichess: {
    style: { borderRadius: 9, backgroundColor: pieceColors.white },
    piece: { role: 'knight', color: 'black' },
  },
  'chess.com': {
    style: { borderRadius: 5, backgroundColor: CHESSCOM_GREEN },
    piece: { role: 'pawn', color: 'white' },
  },
};

const styles = StyleSheet.create({
  mark: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
});

import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '@reactive/silk-native';
import { useEffect, useState } from 'react';
import { Share } from 'react-native';

import { Tip } from '@/components/Tip';
import { type PageHref, siteUrl } from '@/files/basePath';

const WEB = process.env.EXPO_OS === 'web';
/** How long the button says the link was copied. */
const COPIED_MS = 1500;

/**
 * The Share button by the scoresheet's title: a link that opens the
 * position shown, `href`, on any device. The web copies it, and the button
 * shows a tick for a moment; the phone opens its share sheet. At the start
 * there is nothing to share, and it shows disabled.
 */
export function ShareLink({ href }: { readonly href?: PageHref }) {
  const url = href && siteUrl(href);
  // The link last copied, which the tick belongs to: another position has its own.
  const [copied, setCopied] = useState<string>();
  useEffect(() => {
    if (copied === undefined) return;
    const timer = setTimeout(() => setCopied(undefined), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const share = () => {
    if (!url) return;
    // Outside a secure page the browser has no clipboard; a refused copy shows no tick.
    if (WEB) navigator.clipboard?.writeText(url).then(() => setCopied(url), ignore);
    else Share.share({ message: url }).catch(ignore);
  };
  const done = url !== undefined && copied === url;
  const tip = shareTip(url !== undefined, done);
  return (
    // Disabled, the button takes no focus, so the tip takes it to open from the keyboard.
    <Tip tip={tip} focusable={!url}>
      <Button size="sm" variant="outline" disabled={!url} accessibilityLabel={tip} onPress={share}>
        <Ionicons
          name={done ? 'checkmark' : WEB ? 'link-outline' : 'share-social-outline'}
          size={16}
        />
      </Button>
    </Tip>
  );
}

const ignore = () => {};

function shareTip(sharable: boolean, copied: boolean) {
  if (!sharable) return 'Sharing opens after the first move.';
  if (copied) return 'Link copied';
  return WEB ? 'Copy a link to this position' : 'Share a link to this position';
}

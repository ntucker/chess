import { useTheme } from '@reactive/silk-native';

import { opensUrl } from '@/components/ExternalLink';
import { HeaderButton } from '@/components/HeaderButton';
import { Icon } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import { useNeedsInstall } from '@/resources/appUpdate';

/** The newest Android build, which .github/workflows/android.yml publishes. */
const APK_URL = 'https://github.com/ntucker/chess/releases/download/android/opening-night.apk';

/**
 * The header's button, lit in the accent, that downloads the newest APK in
 * the browser, shown only when the app can't update itself to it.
 */
export function InstallUpdate() {
  const { theme } = useTheme();
  if (!useNeedsInstall()) return null;
  return (
    <Tip tip="Download the new version, then open it to install">
      <HeaderButton
        {...opensUrl(APK_URL)}
        face={() => (
          <Icon
            name="arrow-up-circle-outline"
            size={22}
            color={theme.semantic.color.tones.accent.text}
          />
        )}
        accessibilityRole="link"
        accessibilityLabel="Install the new version"
      />
    </Tip>
  );
}

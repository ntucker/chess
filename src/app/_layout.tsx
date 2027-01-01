// localStorage on Android, where the app remembers its settings, progress, accounts, saved
// set-ups, the games of the learner and the people practised against, and what Stockfish made of
// the learner's moves (src/context/storage.ts). The web has its own.
import 'expo-sqlite/localStorage/install';

import { DataProvider, getDefaultManagers } from '@data-client/react';
import { useFonts } from 'expo-font';
import type { ErrorBoundaryProps } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CutTextReveal } from '@/components/CutTextReveal';
import { ScreenFailure } from '@/components/NewVersion';
import { ProfileLoader } from '@/components/opponent/ProfileLoader';
import { ScreenStack } from '@/components/ScreenStack';
import { EnginesWhileNeeded } from '@/engine/demand';
import { NetworkHost } from '@/maia/NetworkHost';
import { TunerHost } from '@/maia/tuning/TunerHost';
import { PatriciaHost } from '@/patricia/PatriciaHost';
import { AccountsSync } from '@/resources/accounts';
import { AnalysisManager } from '@/resources/analysis';
import { AppUpdates } from '@/resources/appUpdate';
import { LichessTokens } from '@/resources/lichessTokens';
import { PlayersSync, ProfilesSync } from '@/resources/profiles';
import { ProgressSync } from '@/resources/progress';
import { SavedSetupsSync } from '@/resources/savedSetups';
import { TrainingSync } from '@/resources/training';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { FullStockfishHost } from '@/stockfish/FullStockfishHost';
import { StockfishHost } from '@/stockfish/StockfishHost';
import { AppTheme } from '@/theme/AppTheme';
import { FONT_FILES } from '@/theme/fontFiles';

const managers = () => [
  new ProgressSync(),
  new AccountsSync(),
  new SavedSetupsSync(),
  new ProfilesSync(),
  new PlayersSync(),
  new TrainingSync(),
  new LichessTokens(),
  new AnalysisManager(),
  new AppUpdates(),
  ...getDefaultManagers(),
];

export default function RootLayout() {
  const [fontsLoaded, fontsError] = useFonts(FONT_FILES);
  // Native waits under the splash screen; the web page is rendered on the
  // server and shows fallback fonts until these arrive. An app whose fonts fail
  // opens without them.
  if (!fontsLoaded && !fontsError && process.env.EXPO_OS !== 'web') return null;

  return (
    // Gesture handler's gestures (the review's graph) work only inside it.
    <GestureHandlerRootView style={styles.root}>
      <Providers>
        <EnginesWhileNeeded
          hosts={{
            stockfish: <StockfishHost />,
            'stockfish-full': <FullStockfishHost />,
            patricia: <PatriciaHost />,
          }}
        >
          {/* Every screen ships in the app's first file (app.json turns off
              Expo Router's asyncRoutes): a screen whose file loads on its
              first visit opens empty for a moment, even in a transition,
              since its Suspense boundary is new. A screen left
              underneath stays mounted: ScreenStack tells it so. */}
          <ScreenStack />
          <CutTextReveal />
          <ProfileLoader />
          <NetworkHost />
          <TunerHost />
        </EnginesWhileNeeded>
      </Providers>
    </GestureHandlerRootView>
  );
}

/** What every page's header reads, the failure page's too: the store, the settings and the theme. */
function Providers({ children }: { readonly children: ReactNode }) {
  return (
    <DataProvider managers={managers}>
      <SettingsProvider>
        <AppTheme>{children}</AppTheme>
      </SettingsProvider>
    </DataProvider>
  );
}

/**
 * Any screen that fails, in place of the whole app (Expo Router's boundary),
 * with a reload when a file the screen loads late is gone because the site
 * deployed a newer build. It replaces RootLayout, so it has Providers of its
 * own. (The Stack's screen boundary would keep them but skips layouts.)
 */
export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return (
    <Providers>
      <ScreenFailure error={error} />
    </Providers>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });

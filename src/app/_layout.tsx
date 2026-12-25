// localStorage on Android, where the app remembers its settings, progress, accounts and saved
// set-ups (src/context/storage.ts). The web has its own.
import 'expo-sqlite/localStorage/install';

import { DataProvider, getDefaultManagers } from '@data-client/react';
import { useFonts } from 'expo-font';
import type { ErrorBoundaryProps } from 'expo-router';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CutTextReveal } from '@/components/CutTextReveal';
import { ScreenFailure } from '@/components/NewVersion';
import { ScreenStack } from '@/components/ScreenStack';
import { EnginesWhileNeeded } from '@/engine/demand';
import { PatriciaHost } from '@/patricia/PatriciaHost';
import { AccountsSync } from '@/resources/accounts';
import { AnalysisManager } from '@/resources/analysis';
import { LichessTokens } from '@/resources/lichessTokens';
import { ProgressSync } from '@/resources/progress';
import { SavedSetupsSync } from '@/resources/savedSetups';
import { SettingsProvider } from '@/settings/SettingsProvider';
import { FullStockfishHost } from '@/stockfish/FullStockfishHost';
import { StockfishHost } from '@/stockfish/StockfishHost';
import { AppTheme } from '@/theme/AppTheme';
import { FONT_FILES } from '@/theme/fontFiles';

const managers = () => [
  new ProgressSync(),
  new AccountsSync(),
  new SavedSetupsSync(),
  new LichessTokens(),
  new AnalysisManager(),
  ...getDefaultManagers(),
];

export default function RootLayout() {
  const [fontsLoaded] = useFonts(FONT_FILES);
  // Native waits under the splash screen; the web page is rendered on the
  // server and shows fallback fonts until these arrive.
  if (!fontsLoaded && process.env.EXPO_OS !== 'web') return null;

  return (
    // Gesture handler's gestures (the review's graph) work only inside it.
    <GestureHandlerRootView style={styles.root}>
      <DataProvider managers={managers}>
        <SettingsProvider>
          <AppTheme>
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
            </EnginesWhileNeeded>
          </AppTheme>
        </SettingsProvider>
      </DataProvider>
    </GestureHandlerRootView>
  );
}

/**
 * Any screen that fails, in place of the whole app (Expo Router's boundary),
 * with a reload when a file the screen loads late is gone because the site
 * deployed a newer build. It replaces RootLayout, providers and all, so it
 * themes itself, with its own SettingsProvider for the learner's theme.
 * (The Stack's screen boundary would keep the providers but skips layouts.)
 */
export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return (
    <SettingsProvider>
      <AppTheme>
        <ScreenFailure error={error} />
      </AppTheme>
    </SettingsProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });

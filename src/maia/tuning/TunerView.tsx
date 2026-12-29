'use dom';

// The hidden web view that tunes a network on Android, where the app's own
// JavaScript engine (Hermes) has no WebAssembly: an Expo DOM component, like
// the engines' (src/engine/EngineView.tsx). The work is in a Web Worker inside
// it, since every web view of the app draws on one thread, the board's too.
import type { DOMProps } from 'expo/dom';
import { useEffect } from 'react';

import { decodeBase64, encodeBase64 } from '@/files/base64';

import { startTuner } from './startTuner';
import type { Tuning } from './tune';

interface Props {
  /** The text of the worker's script: the web view's page can't read the app's files. */
  readonly script: string;
  /** The network's .bin file, as base64: only text crosses. */
  readonly network: string;
  readonly tuning: Tuning;
  readonly onProgress: (done: number) => Promise<void>;
  /** The tuned network's .bin file, as base64. */
  readonly onTuned: (network: string) => Promise<void>;
  readonly onError: (message: string) => Promise<void>;
  readonly dom?: DOMProps;
}

export default function TunerView({
  script,
  network,
  tuning,
  onProgress,
  onTuned,
  onError,
}: Props) {
  useEffect(
    () => {
      try {
        return startTuner(
          script,
          { ...tuning, network: decodeBase64(network).buffer },
          {
            onProgress: (done) => void onProgress(done),
            onTuned: (tuned) => void onTuned(encodeBase64(tuned)),
            onError: (message) => void onError(message),
          },
        );
      } catch (error) {
        // No worker started. The app, outside the web view, sees nothing thrown here.
        void onError(String(error));
        return undefined;
      }
    },
    // Once: a page that starts again starts over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return null;
}

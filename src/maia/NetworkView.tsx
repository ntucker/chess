'use dom';

// The hidden web view that runs Maia's networks on Android, where the app's
// own JavaScript engine (Hermes) has no WebAssembly: an Expo DOM component,
// like the engines' (src/engine/EngineView.tsx). The work is in a Web Worker
// inside it, since every web view of the app draws on one thread, the board's
// too.
import { type DOMImperativeFactory, type DOMProps, useDOMImperativeHandle } from 'expo/dom';
import { type Ref, useEffect, useRef } from 'react';

import type { MaiaResponse } from './maia.worker';
import {
  packResponse,
  type SentRequest,
  type SentResponse,
  unpackRequest,
} from './networkMessages';
import { type ScriptWorker, startScript } from './scriptWorker';

export interface NetworkViewRef {
  /** Asks the worker, once it has started. */
  post(request: SentRequest): void;
}

interface Props {
  readonly ref: Ref<NetworkViewRef>;
  /** The text of the worker's script: the web view's page can't read the app's files. */
  readonly script: string;
  /** Called each time the page (re)loads, ready for requests. */
  readonly onStarted: () => Promise<void>;
  readonly onAnswer: (response: SentResponse) => Promise<void>;
  /** It answers nothing more. */
  readonly onError: (message: string) => Promise<void>;
  readonly dom?: DOMProps;
}

export default function NetworkView({ ref, script, onStarted, onAnswer, onError }: Props) {
  const running = useRef<ScriptWorker>(null);
  useDOMImperativeHandle(
    // Calls cross from the app as JSON; NetworkViewRef says which.
    ref as Ref<DOMImperativeFactory>,
    () => {
      const calls: NetworkViewRef = {
        post: (request) => running.current?.worker.postMessage(unpackRequest(request)),
      };
      return calls as unknown as DOMImperativeFactory;
    },
    [],
  );
  useEffect(() => {
    try {
      const started = startScript(script);
      running.current = started;
      const { worker, stop } = started;
      worker.onmessage = ({ data }: MessageEvent<MaiaResponse>) =>
        void onAnswer(packResponse(data));
      worker.onerror = (event) => void onError(event.message || "Maia's worker stopped");
      void onStarted();
      return stop;
    } catch (error) {
      // No worker started. The app, outside the web view, sees nothing thrown here.
      void onError(String(error));
      return undefined;
    }
    // Once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

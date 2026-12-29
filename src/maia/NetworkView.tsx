'use dom';

// The hidden web view that runs Maia's networks on Android, where the app's
// own JavaScript engine (Hermes) has no WebAssembly: an Expo DOM component,
// like the engines' (src/engine/EngineView.tsx). The work is in a Web Worker
// inside it, since every web view of the app draws on one thread, the board's
// too.
import { type DOMImperativeFactory, type DOMProps, useDOMImperativeHandle } from 'expo/dom';
import { type Ref, useEffect, useRef } from 'react';

import { decodeBase64 } from '@/files/base64';

import type { PositionReading } from './maia';
import type { MaiaRequest, MaiaResponse } from './maia.worker';
import { type ScriptWorker, startScript } from './scriptWorker';

export interface NetworkViewRef {
  /** Hands over the .bin file of `network`, as base64: only text crosses. */
  load(network: string, file: string): void;
  /** Asks what `network`, once loaded, makes of the position after `line`. */
  read(id: number, network: string, line: readonly string[]): void;
}

/** A PositionReading as JSON can carry it. */
export interface SentReading extends Omit<PositionReading, 'fingerprint'> {
  readonly fingerprint: readonly number[];
}

interface Props {
  readonly ref: Ref<NetworkViewRef>;
  /** The text of the worker's script: the web view's page can't read the app's files. */
  readonly script: string;
  /** The networks' WebAssembly, as base64. */
  readonly wasm: string;
  /** Called each time the page (re)loads, ready for `load` and `read`. */
  readonly onStarted: () => Promise<void>;
  readonly onRead: (id: number, reading: SentReading) => Promise<void>;
  /** It couldn't read this position. */
  readonly onUnread: (id: number, message: string) => Promise<void>;
  /** It answers nothing more. */
  readonly onError: (message: string) => Promise<void>;
  readonly dom?: DOMProps;
}

export default function NetworkView({
  ref,
  script,
  wasm,
  onStarted,
  onRead,
  onUnread,
  onError,
}: Props) {
  const running = useRef<ScriptWorker & { readonly compiled: WebAssembly.Module }>(null);
  useDOMImperativeHandle(
    // Calls cross from the app as JSON; NetworkViewRef says which.
    ref as Ref<DOMImperativeFactory>,
    () => {
      const post = (request: MaiaRequest) => running.current?.worker.postMessage(request);
      const calls: NetworkViewRef = {
        load(network, file) {
          if (!running.current) return;
          const { compiled } = running.current;
          post({ network, file: decodeBase64(file).buffer, compiled });
        },
        read: (id, network, line) => post({ id, network, line }),
      };
      return calls as unknown as DOMImperativeFactory;
    },
    [],
  );
  useEffect(() => {
    let left = false;
    const start = async () => {
      const compiled = await WebAssembly.compile(decodeBase64(wasm));
      if (left) return;
      const { worker, stop } = startScript(script);
      worker.onmessage = ({ data }: MessageEvent<MaiaResponse>) => {
        if ('error' in data) return void onUnread(data.id, data.error);
        const { fingerprint, ...reading } = data.reading;
        void onRead(data.id, { ...reading, fingerprint: Array.from(fingerprint) });
      };
      worker.onerror = (event) => void onError(event.message || "Maia's worker stopped");
      running.current = { worker, stop, compiled };
      void onStarted();
    };
    // The app, outside the web view, sees nothing thrown here.
    start().catch((error: unknown) => onError(String(error)));
    return () => {
      left = true;
      running.current?.stop();
    };
    // Once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

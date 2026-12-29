import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { hiddenWebView } from '@/components/hiddenWebView';
import { replaceGoneWebView } from '@/components/webViewGone';
import { useRestarts } from '@/engine/restarts';
import type { Supervisor } from '@/engine/uciEngine';
import { readAsset } from '@/files/readAsset';

import { NETWORK_WASM, WORKER } from './files';
import NetworkView, { type NetworkViewRef } from './NetworkView';
import { networkEvents, useNetworksNeeded } from './runNetwork';

/** Runs Maia's networks for `runNetwork` in a hidden web view, from the first time one is asked. */
export function NetworkHost() {
  const needed = useNetworksNeeded();
  const [running, supervisor] = useRestarts();
  return needed && running ? <Running supervisor={supervisor} /> : null;
}

/** One web view. Each restart mounts a new one, with its own ref: Expo's DOM component binds a ref to the first web view it's given. */
function Running({ supervisor }: { readonly supervisor: Supervisor }) {
  const view = useRef<NetworkViewRef>(null);
  const [files, setFiles] = useState<{ readonly script: string; readonly wasm: string }>();
  const fail = (message: string) => {
    networkEvents.failed(message);
    supervisor.failed();
  };
  useEffect(() => {
    let left = false;
    Promise.all([
      readAsset(WORKER).then((file) => file.text()),
      readAsset(NETWORK_WASM).then((file) => file.base64()),
    ]).then(
      ([script, wasm]) => {
        if (!left) setFiles({ script, wasm });
      },
      (error: unknown) => {
        if (!left) fail(String(error));
      },
    );
    return () => {
      left = true;
      networkEvents.gone();
    };
    // Once: the files are the app's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!files) return null;
  return (
    <View pointerEvents="none" style={hiddenWebView}>
      <NetworkView
        ref={view}
        {...files}
        onStarted={async () => {
          if (view.current) networkEvents.started(view.current);
        }}
        onRead={async (id, reading) => {
          supervisor.ready();
          networkEvents.read(id, reading);
        }}
        onUnread={async (id, message) => networkEvents.unread(id, message)}
        onError={async (message) => fail(message)}
        dom={{
          style: hiddenWebView,
          // To free memory, or it crashed.
          onRenderProcessGone: () => {
            networkEvents.gone();
            replaceGoneWebView(supervisor.failed);
          },
        }}
      />
    </View>
  );
}

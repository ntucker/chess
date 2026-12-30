import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { hiddenWebView } from '@/components/hiddenWebView';
import { replaceGoneWebView } from '@/components/webViewGone';
import { useRestarts } from '@/engine/restarts';
import type { Supervisor } from '@/engine/uciEngine';
import { readAsset } from '@/files/readAsset';

import { WORKER } from './files';
import { packRequest, unpackResponse } from './networkMessages';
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
  const [script, setScript] = useState<string>();
  const fail = (message: string) => {
    networkEvents.failed(message);
    supervisor.failed();
  };
  useEffect(() => {
    let left = false;
    readAsset(WORKER)
      .then((file) => file.text())
      .then(
        (text) => {
          if (!left) setScript(text);
        },
        (error: unknown) => {
          if (!left) fail(String(error));
        },
      );
    return () => {
      left = true;
      networkEvents.gone();
    };
    // Once: the file is the app's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (script === undefined) return null;
  return (
    <View pointerEvents="none" style={hiddenWebView}>
      <NetworkView
        ref={view}
        script={script}
        onStarted={async () => {
          const page = view.current;
          if (page) networkEvents.started((request) => page.post(packRequest(request)));
        }}
        onAnswer={async (response) => {
          // That a network has loaded doesn't show yet that it runs.
          if ('reading' in response) supervisor.ready();
          networkEvents.answered(unpackResponse(response));
        }}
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

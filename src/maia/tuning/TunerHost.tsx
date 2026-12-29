import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { decodeBase64, encodeBase64 } from '@/files/base64';
import { readAsset } from '@/files/readAsset';

import { TUNER } from './files';
import { type TunerJob, useTunerJob } from './tuner';
import TunerView from './TunerView';

/** Runs what `tuneNetwork` is asked, in a hidden web view that lasts as long. */
export function TunerHost() {
  const job = useTunerJob();
  return job ? <Running key={job.id} job={job} /> : null;
}

function Running({ job }: { readonly job: TunerJob }) {
  const { network, ...tuning } = job.request;
  const [script, setScript] = useState<string>();
  useEffect(() => {
    readAsset(TUNER)
      .then((file) => file.text())
      .then(setScript, (error: unknown) => job.onError(String(error)));
  }, [job]);
  // Sent once: the web view starts from its first props.
  const [base64] = useState(() => encodeBase64(network));
  if (script === undefined) return null;
  return (
    <View pointerEvents="none" style={styles.hidden}>
      <TunerView
        script={script}
        network={base64}
        tuning={tuning}
        onProgress={async (done) => job.onProgress(done)}
        onTuned={async (tuned) => job.onTuned(decodeBase64(tuned).buffer)}
        onError={async (message) => job.onError(message)}
        dom={{
          style: styles.hidden,
          // To free memory, or it crashed: what it had learned is gone.
          onRenderProcessGone: () => job.onError('Android stopped the web view'),
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Kept on screen but invisible: a web view that's laid out keeps running.
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});

import { expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import TunerView from './TunerView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('tells the app when no worker starts', async () => {
  // As here: jsdom has none.
  const onError = jest.fn(async (_message: string) => {});
  const root = createRoot(document.createElement('div'));
  await act(async () =>
    root.render(
      <TunerView
        script=""
        network=""
        tuning={{ games: [], passes: 1, rate: 1e-4 }}
        onProgress={async () => {}}
        onTuned={async () => {}}
        onError={onError}
      />,
    ),
  );
  expect(onError).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
});

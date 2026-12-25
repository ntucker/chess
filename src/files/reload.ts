import { reloadAppAsync } from 'expo';

/** Starts the app's JavaScript over, at the address the phone opened the app with. */
export function reload() {
  void reloadAppAsync();
}

/** None: a move home within the app also clears a failure shown in the app's place, and there is no newer build to load. */
export const reloadHome: (() => void) | undefined = undefined;

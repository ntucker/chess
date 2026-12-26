// Looks for a newer build before the rest of the app loads (index.ts). An update
// can break the app without a crash, its screens never drawing or its store
// never starting: this look still brings the update that fixes it. The store
// asks again (AppUpdates), to know the answer.
import { downloadUpdate, UPDATES_ITSELF } from './appUpdate';

if (UPDATES_ITSELF) downloadUpdate().catch(() => {});

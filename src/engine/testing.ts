// Helpers for tests that script or run engines. Metro bundles only what the
// app imports, so this never ships.
import type { Supervisor } from './uciEngine';

/** A supervisor for an engine in a test (`UciEngine.attach`) that never restarts it. */
export const NO_RESTARTS: Supervisor = { ready() {}, failed() {} };

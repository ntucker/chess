// The site updates itself: loading a page again gets the newest build
// (newVersion.ts). Kept apart so the web build leaves expo-updates out.
import type * as native from './appUpdate';

export const UPDATES_ITSELF: typeof native.UPDATES_ITSELF = false;

export const downloadUpdate: typeof native.downloadUpdate = async () => false;

export const updateAtStart: typeof native.updateAtStart = () => {};

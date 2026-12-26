import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Updates from 'expo-updates';
import { AppState } from 'react-native';

import { AppUpdates, updateApp } from './appUpdate';
import { newController } from './testing';

jest.mock('expo-updates', () => ({
  isEnabled: true,
  runtimeVersion: 'this native side',
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
}));
const { checkForUpdateAsync, fetchUpdateAsync } = jest.mocked(Updates);

type Check = Awaited<ReturnType<typeof checkForUpdateAsync>>;
const NOTHING = { isAvailable: false } as Check;
const build = (runtimeVersion: string) =>
  ({ isAvailable: true, manifest: { runtimeVersion } }) as Check;

/** Brings the app to the front, as Android does. */
let comeBack: () => void;
let updates: AppUpdates;

/** A store as the app's DataProvider makes it; its answer once the look it starts with is over. */
async function startApp() {
  updates = new AppUpdates();
  const controller = newController(updates);
  updates.init();
  await jest.advanceTimersByTimeAsync(0);
  return () => controller.getResponse(updateApp, controller.getState()).data;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    comeBack = () => listener('active');
    return { remove: () => (comeBack = () => {}) } as ReturnType<typeof AppState.addEventListener>;
  });
  checkForUpdateAsync.mockReset();
  fetchUpdateAsync.mockReset();
});
afterEach(() => {
  updates.cleanup();
  jest.useRealTimers();
});

describe("the app's updates", () => {
  it('downloads a build this app can run', async () => {
    checkForUpdateAsync.mockResolvedValue(build('this native side'));
    const needsInstall = await startApp();
    expect(fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(needsInstall()).toBe(false);
  });

  it('starts with the look the entry took before the store', async () => {
    checkForUpdateAsync.mockResolvedValue(build('a newer native side'));
    require('@/files/updateAtStart');
    expect(checkForUpdateAsync).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1000);
    const needsInstall = await startApp();
    expect(checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(needsInstall()).toBe(true);
  });

  it('asks for an install, and downloads nothing, when the native side changed', async () => {
    checkForUpdateAsync.mockResolvedValue(build('a newer native side'));
    const needsInstall = await startApp();
    expect(fetchUpdateAsync).not.toHaveBeenCalled();
    expect(needsInstall()).toBe(true);
  });

  it('looks again when the app comes back, at most once in 10 minutes', async () => {
    checkForUpdateAsync.mockResolvedValue(NOTHING);
    const needsInstall = await startApp();
    comeBack();
    await jest.advanceTimersByTimeAsync(0);
    expect(checkForUpdateAsync).toHaveBeenCalledTimes(1);

    checkForUpdateAsync.mockResolvedValue(build('a newer native side'));
    await jest.advanceTimersByTimeAsync(11 * 60_000);
    comeBack();
    await jest.advanceTimersByTimeAsync(0);
    expect(checkForUpdateAsync).toHaveBeenCalledTimes(2);
    expect(needsInstall()).toBe(true);
  });

  it('keeps offering the install while offline', async () => {
    checkForUpdateAsync.mockResolvedValue(build('a newer native side'));
    const needsInstall = await startApp();
    checkForUpdateAsync.mockRejectedValue(new Error('offline'));
    await jest.advanceTimersByTimeAsync(11 * 60_000);
    comeBack();
    await jest.advanceTimersByTimeAsync(0);
    expect(checkForUpdateAsync).toHaveBeenCalledTimes(2);
    expect(needsInstall()).toBe(true);
  });
});

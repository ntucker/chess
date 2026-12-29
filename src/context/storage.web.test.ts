import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { readStorage, remakeableKey, subscribeStorage, writeStorage } from './storage';

afterEach(() => {
  jest.restoreAllMocks();
  localStorage.clear();
});

describe('storage', () => {
  it('keeps what it could not save for the rest of the visit', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    writeStorage('test', 'first');
    expect(readStorage('test')).toBe('first');

    // Once storage works again, the saved text is read from it.
    setItem.mockRestore();
    writeStorage('test', 'second');
    expect(localStorage.getItem('test')).toBe('second');
    expect(readStorage('test')).toBe('second');
  });

  it('makes room, when full, by keeping what can be made again for this visit only', () => {
    writeStorage(remakeableKey('large'), 'x');
    localStorage.setItem('games', 'kept');
    const { setItem } = Storage.prototype;
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      text: string,
    ) {
      if (localStorage.length >= 2) throw new Error('QuotaExceededError');
      setItem.call(this, key, text);
    });
    writeStorage('settings', 'mine');
    expect(localStorage.getItem('settings')).toBe('mine');
    expect(localStorage.getItem('games')).toBe('kept');
    expect(localStorage.getItem(remakeableKey('large'))).toBeNull();
    expect(readStorage(remakeableKey('large'))).toBe('x');
    // With nothing left to take off the device, it is kept for the visit.
    writeStorage('more', 'text');
    expect(localStorage.getItem('more')).toBeNull();
    expect(readStorage('more')).toBe('text');
  });

  it("reads another tab's save over what this visit could not save", () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    writeStorage('test', 'mine');
    const onChange = jest.fn();
    const unsubscribe = subscribeStorage('test', onChange);
    localStorage.setItem('test', 'theirs');
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    expect(onChange).not.toHaveBeenCalled();
    window.dispatchEvent(new StorageEvent('storage', { key: 'test', newValue: 'theirs' }));
    expect(onChange.mock.calls).toEqual([['test', false]]);
    expect(readStorage('test')).toBe('theirs');
    window.dispatchEvent(new StorageEvent('storage', { key: 'test', newValue: null }));
    expect(onChange).toHaveBeenLastCalledWith('test', true);
    unsubscribe();
  });
});

import { describe, expect, it, jest } from '@jest/globals';

import { readAsset } from '@/files/readAsset';
import { SAMPLE } from '@/lesson/lesson.fixture';

import { getLesson, LESSONS } from './lesson';

jest.mock('@/files/readAsset', () => ({ readAsset: jest.fn() }));

describe('getLesson on Android', () => {
  it('reads the lesson from the asset its import() names', async () => {
    const asset = 7;
    jest.spyOn(LESSONS, 'caro-kann').mockResolvedValueOnce({ default: asset });
    const text = async () => JSON.stringify(SAMPLE);
    jest.mocked(readAsset).mockResolvedValueOnce({ text } as Awaited<ReturnType<typeof readAsset>>);
    expect(await getLesson('caro-kann')).toEqual(SAMPLE);
    expect(readAsset).toHaveBeenCalledWith(asset);
  });
});

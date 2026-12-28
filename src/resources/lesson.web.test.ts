import { describe, expect, it, jest } from '@jest/globals';

import { NewVersionError } from '@/files/newVersion';
import { SAMPLE } from '@/lesson/lesson.fixture';

import { getLesson, getLessons, LESSONS } from './lesson';

// Whether the site serves a newer build, without fetching its HTML.
let mockReplaced = false;
jest.mock('@/files/newVersion', () => {
  const actual = jest.requireActual<typeof import('@/files/newVersion')>('@/files/newVersion');
  return {
    ...actual,
    explainLoadFailure: async (error: unknown) =>
      mockReplaced ? new actual.NewVersionError({ cause: error }) : error,
  };
});

describe('getLesson on the web', () => {
  const missing = new Error('Loading module caro-kann-old.js failed.');

  it('fails with a NewVersionError when a newer build removed the lesson’s file', async () => {
    jest.spyOn(LESSONS, 'caro-kann').mockRejectedValueOnce(missing);
    mockReplaced = true;
    await expect(getLesson('caro-kann')).rejects.toBeInstanceOf(NewVersionError);
  });

  it('answers with the data the lesson’s script holds', async () => {
    jest.spyOn(LESSONS, 'caro-kann').mockResolvedValueOnce({ default: SAMPLE });
    expect(await getLesson('caro-kann')).toBe(SAMPLE);
  });

  it('answers several with the same lessons, in the order asked', async () => {
    const italian = { ...SAMPLE, id: 'italian' };
    const load = jest.spyOn(LESSONS, 'italian').mockResolvedValue({ default: italian });
    jest.spyOn(LESSONS, 'french').mockResolvedValue({ default: SAMPLE });
    const lessons = await getLessons(['italian', 'french']);
    expect(lessons).toEqual([italian, SAMPLE]);
    // One object each, which what is worked out of a lesson is kept by.
    expect(await getLesson('italian')).toBe(lessons[0]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps any other failure', async () => {
    // A lesson no test has loaded, since one loaded is kept.
    jest.spyOn(LESSONS, 'slav').mockRejectedValueOnce(missing);
    mockReplaced = false;
    await expect(getLesson('slav')).rejects.toBe(missing);
  });
});

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { SAMPLE } from '@/lesson/lesson.fixture';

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
  // A lesson loaded is kept, so each test loads them afresh.
  type Lessons = typeof import('./lesson');
  let getLesson: Lessons['getLesson'];
  let getLessons: Lessons['getLessons'];
  let getShared: Lessons['getShared'];
  let LESSONS: Lessons['LESSONS'];
  let SHARED: Lessons['SHARED'];
  beforeEach(() => {
    jest.resetModules();
    ({ getLesson, getLessons, getShared, LESSONS, SHARED } =
      jest.requireActual<Lessons>('./lesson'));
    mockReplaced = false;
  });

  const missing = new Error('Loading module caro-kann-old.js failed.');

  it('fails with a NewVersionError when a newer build removed the lesson’s file', async () => {
    jest.spyOn(LESSONS, 'caro-kann').mockRejectedValueOnce(missing);
    mockReplaced = true;
    await expect(getLesson('caro-kann')).rejects.toMatchObject({
      // By name: loaded afresh, its class is another.
      name: 'NewVersionError',
      cause: missing,
    });
  });

  it('fails the same way for a side’s shared file, and else answers with its data', async () => {
    const load = jest.spyOn(SHARED, 'white').mockRejectedValueOnce(missing);
    mockReplaced = true;
    await expect(getShared('white')).rejects.toMatchObject({ name: 'NewVersionError' });
    const shared = {};
    load.mockResolvedValueOnce({ default: shared });
    expect(await getShared('white')).toBe(shared);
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
    jest.spyOn(LESSONS, 'slav').mockRejectedValueOnce(missing);
    await expect(getLesson('slav')).rejects.toBe(missing);
  });

  it('loads only the failed one of several again', async () => {
    const italian = jest.spyOn(LESSONS, 'italian').mockResolvedValue({ default: SAMPLE });
    const french = jest.spyOn(LESSONS, 'french').mockRejectedValueOnce(missing);
    await expect(getLessons(['italian', 'french'])).rejects.toBe(missing);
    french.mockResolvedValueOnce({ default: SAMPLE });
    expect(await getLessons(['italian', 'french'])).toEqual([SAMPLE, SAMPLE]);
    expect(italian).toHaveBeenCalledTimes(1);
  });
});

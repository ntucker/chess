// What a lesson file's module holds differs by platform (metro.transform.js):
// `lessonData` (src/resources/lessonData.ts) reads either. A side's shared
// file (assets/lessons/shared) is one too.
declare module '*.lesson' {
  const file: unknown;
  export default file;
}

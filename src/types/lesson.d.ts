// What a lesson file's module holds differs by platform (metro.transform.js):
// `lessonData` (src/resources/lessonData.ts) reads either.
declare module '*.lesson' {
  const file: unknown;
  export default file;
}
